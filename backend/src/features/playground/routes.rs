//! `/api/playground` routes, ported from `src/routes/playground.ts`. The
//! heavy lifting stays in the existing proxy services; this module only
//! rebuilds the request like the dashboard does.

use actix_web::http::header::{HeaderMap, HeaderName, HeaderValue};
use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::keys::repo as key_repo;
use crate::features::proxy::service as proxy;
use crate::platform::db::models::ClientKey;
use crate::platform::security::guards::{self, AuthContext};
use crate::state::AppState;

async fn load_client_key(state: &AppState, id: &str) -> Result<Option<ClientKey>, AppError> {
    if id.is_empty() {
        return Ok(None);
    }
    Ok(key_repo::find_client_key(&state.db.read, id).await?)
}

fn proxy_headers(req: &HttpRequest) -> HeaderMap {
    let mut headers = req.headers().clone();
    for name in [
        "cookie",
        "authorization",
        "x-api-key",
        "x-router-key",
        "content-length",
        "host",
    ] {
        headers.remove(name);
    }
    headers
}

fn require_dashboard(auth: &AuthContext) -> Result<(), HttpResponse> {
    if auth.is_admin {
        Ok(())
    } else {
        Err(HttpResponse::Forbidden().json(json!({ "error": "Dashboard session required" })))
    }
}

async fn bootstrap(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    if let Err(response) = require_dashboard(&auth) {
        return Ok(response);
    }
    let state = guards::state(&req)?;

    let keys: Vec<Value> = key_repo::list_all_client_keys(&state.db.read)
        .await?
        .into_iter()
        .map(|key| {
            json!({
                "id": key.id,
                "name": key.name,
                "isActive": key.is_active != 0,
                "rateLimit": key.rate_limit,
                "tokenLimit": key.token_limit,
                "usedTokens": key.used_tokens,
                "allowedProviders": key.allowed_providers,
                "isFollowUpstream": key.is_follow_upstream != 0,
            })
        })
        .collect();

    Ok(HttpResponse::Ok().json(json!({ "success": true, "keys": keys })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChatBody {
    client_key_id: String,
    model: String,
    messages: Vec<Value>,
    system: Option<String>,
    temperature: Option<f64>,
    max_tokens: Option<i64>,
    stream: Option<bool>,
}

async fn chat(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<ChatBody>,
) -> Result<HttpResponse, AppError> {
    if let Err(response) = require_dashboard(&auth) {
        return Ok(response);
    }
    let state = guards::state(&req)?;

    let client_key = load_client_key(&state, &body.client_key_id).await?;
    let Some(client_key) = client_key.filter(|key| key.is_active != 0) else {
        return Ok(HttpResponse::BadRequest()
            .json(json!({ "error": "Selected client key is missing or inactive" })));
    };

    let mut messages = body.messages.clone();
    if let Some(system) = body
        .system
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        messages.insert(0, json!({ "role": "system", "content": system }));
    }

    let mut payload = serde_json::Map::new();
    payload.insert("model".into(), json!(body.model));
    payload.insert("messages".into(), json!(messages));
    payload.insert("stream".into(), json!(body.stream.unwrap_or(true)));
    if let Some(temperature) = body.temperature {
        payload.insert("temperature".into(), json!(temperature));
    }
    if let Some(max_tokens) = body.max_tokens {
        payload.insert("max_tokens".into(), json!(max_tokens));
    }

    proxy::openai::proxy_openai_chat_completions(
        &state,
        &proxy_headers(&req),
        Value::Object(payload),
        Some(&client_key),
    )
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MessagesBody {
    client_key_id: String,
    model: String,
    messages: Vec<Value>,
    system: Option<String>,
    max_tokens: Option<i64>,
    temperature: Option<f64>,
    stream: Option<bool>,
}

async fn messages(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<MessagesBody>,
) -> Result<HttpResponse, AppError> {
    if let Err(response) = require_dashboard(&auth) {
        return Ok(response);
    }
    let state = guards::state(&req)?;

    let client_key = load_client_key(&state, &body.client_key_id).await?;
    let Some(client_key) = client_key.filter(|key| key.is_active != 0) else {
        return Ok(HttpResponse::BadRequest()
            .json(json!({ "error": "Selected client key is missing or inactive" })));
    };

    let mut headers = proxy_headers(&req);
    if !headers.contains_key("anthropic-version") {
        headers.insert(
            HeaderName::from_static("anthropic-version"),
            HeaderValue::from_static("2023-06-01"),
        );
    }

    let mut payload = serde_json::Map::new();
    payload.insert("model".into(), json!(body.model));
    payload.insert("messages".into(), json!(body.messages));
    payload.insert("max_tokens".into(), json!(body.max_tokens.unwrap_or(1024)));
    payload.insert("stream".into(), json!(body.stream.unwrap_or(true)));
    if let Some(system) = body
        .system
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        payload.insert("system".into(), json!(system));
    }
    if let Some(temperature) = body.temperature {
        payload.insert("temperature".into(), json!(temperature));
    }

    proxy::anthropic::proxy_anthropic_messages(
        &state,
        &headers,
        Value::Object(payload),
        Some(&client_key),
    )
    .await
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/api/playground")
            .route("/bootstrap", web::get().to(bootstrap))
            .route("/chat", web::post().to(chat))
            .route("/messages", web::post().to(messages)),
    );
}
