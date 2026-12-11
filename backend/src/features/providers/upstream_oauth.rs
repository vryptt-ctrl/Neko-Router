//! `/api/upstreams` OAuth/device-code routes, ported from
//! `src/routes/upstreams/oauth.ts`: GitHub Copilot device login, Antigravity
//! Google OAuth and OpenAI Codex PKCE.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::providers::service::generate_random_alias;
use crate::features::providers::{antigravity, codex, copilot};
use crate::platform::security::guards::{self, AuthContext};
use crate::platform::util::now_ms;

const UNAUTHORIZED: &str = "Unauthorized access to upstream keys";

fn random_suffix(length: usize) -> String {
    use rand::Rng;
    const CHARS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut rng = rand::rng();
    (0..length)
        .map(|_| CHARS[rng.random_range(0..CHARS.len())] as char)
        .collect()
}

fn with_success(data: Value) -> Value {
    let mut body = serde_json::Map::new();
    body.insert("success".into(), json!(true));
    if let Value::Object(data) = data {
        for (key, value) in data {
            body.insert(key, value);
        }
    }
    Value::Object(body)
}

fn parse_optional_json(payload: &web::Bytes) -> Value {
    if payload.is_empty() {
        return json!({});
    }
    serde_json::from_slice(payload).unwrap_or_else(|_| json!({}))
}

async fn generate_alias(_req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    Ok(HttpResponse::Ok().json(json!({ "alias": generate_random_alias() })))
}

async fn copilot_device_code(
    req: HttpRequest,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;

    match copilot::request_github_device_code(&state.http).await {
        Ok(data) => Ok(HttpResponse::Ok().json(with_success(data))),
        Err(error) => Ok(HttpResponse::InternalServerError().json(json!({
            "success": false,
            "error": error,
        }))),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeviceCodeBody {
    device_code: Option<String>,
}

async fn copilot_poll_token(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<DeviceCodeBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;

    let Some(device_code) = body
        .device_code
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return Ok(HttpResponse::BadRequest().json(json!({
            "status": "error",
            "error": "deviceCode is required",
        })));
    };

    Ok(HttpResponse::Ok().json(copilot::poll_github_device_token(&state, device_code).await))
}

async fn antigravity_auth_url(
    req: HttpRequest,
    auth: AuthContext,
    payload: web::Bytes,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;
    let body = parse_optional_json(&payload);

    let redirect_uri = body
        .get("redirectUri")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| antigravity::REDIRECT_URI.to_string());
    let state_id = format!("ag_{}_{}", now_ms(), random_suffix(6));
    let auth_url = antigravity::build_auth_url(&state.config, &redirect_uri, &state_id);

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "authUrl": auth_url,
        "state": state_id,
        "redirectUri": redirect_uri,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AntigravityExchangeBody {
    code: String,
    redirect_uri: Option<String>,
}

async fn antigravity_exchange(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<AntigravityExchangeBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;

    if body.code.trim().is_empty() {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "Authorization code is required",
        })));
    }

    let redirect_uri = body
        .redirect_uri
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(antigravity::REDIRECT_URI);

    match antigravity::exchange_code(&state, &body.code, redirect_uri).await {
        Ok(data) => Ok(HttpResponse::Ok().json(with_success(data))),
        Err(error) => Ok(HttpResponse::InternalServerError().json(json!({
            "success": false,
            "error": error,
        }))),
    }
}

async fn codex_auth_url(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;

    let (code_verifier, code_challenge) = codex::generate_pkce();
    let state_id = format!("cx_{}_{}", now_ms(), random_suffix(6));
    let auth_url = codex::build_auth_url(&state_id, &code_challenge);

    codex::register_session(
        &state.codex_sessions,
        codex::CodexSession {
            state: state_id.clone(),
            code_verifier: code_verifier.clone(),
            redirect_uri: codex::REDIRECT_URI.to_string(),
            status: "pending".to_string(),
            error: None,
            result: None,
            created_at: now_ms(),
        },
    );

    let (port, server_running, _error) = codex::start_callback_server(
        state.codex_sessions.clone(),
        state.codex_callback_started.clone(),
        state.http.clone(),
    )
    .await;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "authUrl": auth_url,
        "state": state_id,
        "codeVerifier": code_verifier,
        "localPort": port,
        "serverRunning": server_running,
    })))
}

#[derive(Deserialize)]
struct CodexStatusQuery {
    state: Option<String>,
}

async fn codex_status(
    req: HttpRequest,
    auth: AuthContext,
    query: web::Query<CodexStatusQuery>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;

    let Some(state_id) = query.state.as_deref().filter(|value| !value.is_empty()) else {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "State parameter is required",
        })));
    };

    let Some(session) = codex::get_session(&state.codex_sessions, state_id) else {
        return Ok(HttpResponse::Ok().json(json!({
            "success": false,
            "status": "expired",
            "error": "Session expired",
        })));
    };

    match session.status.as_str() {
        "done" => {
            codex::remove_session(&state.codex_sessions, state_id);
            Ok(HttpResponse::Ok().json(json!({
                "success": true,
                "status": "done",
                "result": session.result,
            })))
        }
        "error" => {
            codex::remove_session(&state.codex_sessions, state_id);
            Ok(HttpResponse::Ok().json(json!({
                "success": false,
                "status": "error",
                "error": session.error.unwrap_or_default(),
            })))
        }
        _ => Ok(HttpResponse::Ok().json(json!({
            "success": true,
            "status": "pending",
        }))),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CodexExchangeBody {
    code: String,
    code_verifier: String,
    redirect_uri: Option<String>,
}

async fn codex_exchange(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<CodexExchangeBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;

    if body.code.trim().is_empty() {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "Authorization code or callback URL is required",
        })));
    }

    let clean_code = crate::platform::util::extract_oauth_code(&body.code);
    let redirect_uri = body
        .redirect_uri
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(codex::REDIRECT_URI);

    match codex::exchange_code(
        &state.http,
        &clean_code,
        body.code_verifier.trim(),
        redirect_uri,
    )
    .await
    {
        Ok(data) => Ok(HttpResponse::Ok().json(with_success(
            serde_json::to_value(data).unwrap_or_else(|_| json!({})),
        ))),
        Err(error) => Ok(HttpResponse::InternalServerError().json(json!({
            "success": false,
            "error": error,
        }))),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportTokenBody {
    access_token: String,
}

async fn codex_import_token(
    _req: HttpRequest,
    auth: AuthContext,
    body: web::Json<ImportTokenBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;

    let token = body.access_token.trim();
    if token.is_empty() {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "Access token is required",
        })));
    }

    let claims = codex::extract_jwt_claims(token);
    let mut result = serde_json::Map::new();
    result.insert("success".into(), json!(true));
    result.insert("accessToken".into(), json!(token));
    if let Some(email) = claims.email {
        result.insert("email".into(), json!(email));
    }
    if let Some(name) = claims.name {
        result.insert("name".into(), json!(name));
    }
    if let Some(account_id) = claims.chatgpt_account_id {
        result.insert("chatgptAccountId".into(), json!(account_id));
    }
    if let Some(plan_type) = claims.chatgpt_plan_type {
        result.insert("chatgptPlanType".into(), json!(plan_type));
    }
    if let Some(expires_at) = claims.exp_ms {
        result.insert("expiresAt".into(), json!(expires_at));
    }

    Ok(HttpResponse::Ok().json(Value::Object(result)))
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    // Registered as individual resources (not a second `/api/upstreams`
    // scope) so they can coexist with the main upstreams scope. They are
    // wired before it so `/generate-alias` wins over `/{id}`.
    cfg.route(
        "/api/upstreams/generate-alias",
        web::get().to(generate_alias),
    )
    .route(
        "/api/upstreams/copilot/device-code",
        web::post().to(copilot_device_code),
    )
    .route(
        "/api/upstreams/copilot/poll-token",
        web::post().to(copilot_poll_token),
    )
    .route(
        "/api/upstreams/antigravity/auth-url",
        web::post().to(antigravity_auth_url),
    )
    .route(
        "/api/upstreams/antigravity/exchange",
        web::post().to(antigravity_exchange),
    )
    .route(
        "/api/upstreams/codex/auth-url",
        web::post().to(codex_auth_url),
    )
    .route("/api/upstreams/codex/status", web::get().to(codex_status))
    .route(
        "/api/upstreams/codex/exchange",
        web::post().to(codex_exchange),
    )
    .route(
        "/api/upstreams/codex/import-token",
        web::post().to(codex_import_token),
    );
}
