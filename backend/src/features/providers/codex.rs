//! OpenAI Codex provider support, ported from `src/services/codex.ts`:
//! token refresh/persistence, request transform to the Responses API, and
//! non-streaming response conversion back to Chat Completions.

use base64::Engine;
use serde_json::{json, Value};

use crate::features::providers::repo as upstream_repo;
use crate::features::providers::service::{parse_upstream_key_entries, UpstreamKeyEntry};
use crate::platform::util::{js_string, now_ms};
use crate::state::AppState;

pub const CLIENT_ID: &str = "app_EMoamEEZ73f0CkXaXp7hrann";
pub const TOKEN_URL: &str = "https://auth.openai.com/oauth/token";
pub const BASE_URL: &str = "https://chatgpt.com/backend-api/codex/responses";
pub const ORIGINATOR: &str = "codex_cli_rs";
pub const USER_AGENT: &str = "codex_cli_rs/0.136.0";

#[derive(Debug, Clone, Default)]
pub struct CodexClaims {
    pub email: Option<String>,
    pub name: Option<String>,
    pub chatgpt_account_id: Option<String>,
    pub chatgpt_plan_type: Option<String>,
    pub exp_ms: Option<i64>,
}

pub fn extract_jwt_claims(jwt: &str) -> CodexClaims {
    let parts: Vec<&str> = jwt.split('.').collect();
    if parts.len() != 3 || parts[1].is_empty() {
        return CodexClaims::default();
    }

    let payload = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(parts[1])
        .or_else(|_| {
            let padded = format!("{}{}", parts[1], "=".repeat((4 - parts[1].len() % 4) % 4));
            base64::engine::general_purpose::STANDARD.decode(padded)
        });
    let Ok(payload) = payload else {
        return CodexClaims::default();
    };
    let Ok(value) = serde_json::from_slice::<Value>(&payload) else {
        return CodexClaims::default();
    };

    let auth = value
        .get("https://api.openai.com/auth")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let profile = value
        .get("https://api.openai.com/profile")
        .cloned()
        .unwrap_or_else(|| json!({}));

    let first_string = |values: Vec<Option<&str>>| {
        values
            .into_iter()
            .flatten()
            .find(|value| !value.is_empty())
            .map(str::to_string)
    };

    CodexClaims {
        email: first_string(vec![
            profile.get("email").and_then(Value::as_str),
            value.get("email").and_then(Value::as_str),
            value.get("preferred_username").and_then(Value::as_str),
        ]),
        name: first_string(vec![
            profile.get("name").and_then(Value::as_str),
            value.get("name").and_then(Value::as_str),
        ]),
        chatgpt_account_id: first_string(vec![
            auth.get("chatgpt_account_id").and_then(Value::as_str),
            value.get("account_id").and_then(Value::as_str),
        ]),
        chatgpt_plan_type: first_string(vec![
            auth.get("chatgpt_plan_type").and_then(Value::as_str),
            value.get("plan_type").and_then(Value::as_str),
        ]),
        exp_ms: value
            .get("exp")
            .and_then(Value::as_i64)
            .map(|exp| exp * 1000),
    }
}

#[derive(Debug, Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexTokenResult {
    pub access_token: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id_token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_in: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chatgpt_account_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chatgpt_plan_type: Option<String>,
}

#[derive(Debug, Clone)]
pub struct CodexSession {
    pub state: String,
    pub code_verifier: String,
    pub redirect_uri: String,
    /// `pending`, `done` or `error`.
    pub status: String,
    pub error: Option<String>,
    pub result: Option<CodexTokenResult>,
    pub created_at: i64,
}

pub const AUTHORIZE_URL: &str = "https://auth.openai.com/oauth/authorize";
pub const REDIRECT_URI: &str = "http://localhost:1455/auth/callback";
pub const FIXED_PORT: u16 = 1455;
pub const SCOPE: &str = "openid profile email offline_access";
const SESSION_TTL_MS: i64 = 10 * 60 * 1000;

/// PKCE verifier/challenge pair (S256), matching `generatePkce` in TS.
pub fn generate_pkce() -> (String, String) {
    use rand::RngCore;
    use sha2::{Digest, Sha256};

    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    let verifier = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes);
    let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .encode(Sha256::digest(verifier.as_bytes()));
    (verifier, challenge)
}

pub fn build_auth_url(state: &str, code_challenge: &str) -> String {
    let params = [
        ("response_type", "code"),
        ("client_id", CLIENT_ID),
        ("redirect_uri", REDIRECT_URI),
        ("scope", SCOPE),
        ("code_challenge", code_challenge),
        ("code_challenge_method", "S256"),
        ("id_token_add_organizations", "true"),
        ("codex_cli_simplified_flow", "true"),
        ("originator", ORIGINATOR),
        ("state", state),
    ];
    let query = params
        .iter()
        .map(|(key, value)| {
            format!(
                "{}={}",
                crate::platform::util::form_encode(key),
                crate::platform::util::form_encode(value)
            )
        })
        .collect::<Vec<_>>()
        .join("&");
    format!("{AUTHORIZE_URL}?{query}")
}

/// Exchanges a Codex authorization code (PKCE) for ChatGPT tokens.
pub async fn exchange_code(
    http: &reqwest::Client,
    code: &str,
    code_verifier: &str,
    redirect_uri: &str,
) -> Result<CodexTokenResult, String> {
    let form = [
        ("grant_type", "authorization_code"),
        ("client_id", CLIENT_ID),
        ("code", code),
        ("redirect_uri", redirect_uri),
        ("code_verifier", code_verifier),
    ];

    let response = http
        .post(TOKEN_URL)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Accept", "application/json")
        .form(&form)
        .timeout(std::time::Duration::from_secs(20))
        .send()
        .await
        .map_err(|error| error.to_string())?;

    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        return Err(format!(
            "OpenAI Codex token exchange failed ({status}): {text}"
        ));
    }

    let json: Value = response.json().await.map_err(|error| error.to_string())?;
    let access_token = json
        .get("access_token")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    let refresh_token = json
        .get("refresh_token")
        .and_then(Value::as_str)
        .map(str::to_string);
    let id_token = json
        .get("id_token")
        .and_then(Value::as_str)
        .map(str::to_string);
    let expires_in = json.get("expires_in").and_then(Value::as_i64);

    let claims = if let Some(id) = &id_token {
        extract_jwt_claims(id)
    } else if !access_token.is_empty() {
        extract_jwt_claims(&access_token)
    } else {
        CodexClaims::default()
    };

    Ok(CodexTokenResult {
        access_token,
        refresh_token,
        id_token,
        expires_in,
        expires_at: expires_in
            .map(|seconds| now_ms() + seconds * 1000)
            .or(claims.exp_ms),
        email: claims.email,
        name: claims.name,
        chatgpt_account_id: claims.chatgpt_account_id,
        chatgpt_plan_type: claims.chatgpt_plan_type,
    })
}

pub fn register_session(
    sessions: &parking_lot::Mutex<std::collections::HashMap<String, CodexSession>>,
    session: CodexSession,
) {
    let now = now_ms();
    let mut map = sessions.lock();
    map.retain(|_, existing| now - existing.created_at <= SESSION_TTL_MS);
    map.insert(session.state.clone(), session);
}

pub fn get_session(
    sessions: &parking_lot::Mutex<std::collections::HashMap<String, CodexSession>>,
    state: &str,
) -> Option<CodexSession> {
    sessions.lock().get(state).cloned()
}

pub fn remove_session(
    sessions: &parking_lot::Mutex<std::collections::HashMap<String, CodexSession>>,
    state: &str,
) {
    sessions.lock().remove(state);
}

fn parse_query_pairs(query: &str) -> std::collections::HashMap<String, String> {
    query
        .split('&')
        .filter(|pair| !pair.is_empty())
        .map(|pair| {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            (
                crate::platform::util::form_decode(key),
                crate::platform::util::form_decode(value),
            )
        })
        .collect()
}

fn render_result_page(success: bool, message: &str) -> String {
    let color = if success { "#10b981" } else { "#ef4444" };
    let title = if success {
        "Authorization Successful"
    } else {
        "Authorization Failed"
    };
    format!(
        r#"<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>{title}</title>
  <style>
    body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #09090b; color: #f4f4f5; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }}
    .card {{ background: #18181b; border: 1px solid #27272a; padding: 2rem; border-radius: 12px; max-width: 420px; text-align: center; box-shadow: 0 10px 25px rgba(0,0,0,0.5); }}
    h2 {{ color: {color}; margin-top: 0; }}
    p {{ color: #a1a1aa; font-size: 14px; line-height: 1.5; }}
  </style>
</head>
<body>
  <div class="card">
    <h2>{title}</h2>
    <p>{message}</p>
    <p style="margin-top: 1.5rem; font-size: 12px; color: #71717a;">This window will close automatically or you can close it now.</p>
  </div>
  <script>
    setTimeout(() => {{ window.close(); }}, 3000);
  </script>
</body>
</html>"#
    )
}

async fn write_callback_response(
    stream: &mut tokio::net::TcpStream,
    status: &str,
    content_type: &str,
    body: &str,
) {
    use tokio::io::AsyncWriteExt;

    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.flush().await;
}

async fn serve_callback(
    mut stream: tokio::net::TcpStream,
    sessions: std::sync::Arc<parking_lot::Mutex<std::collections::HashMap<String, CodexSession>>>,
    http: reqwest::Client,
) {
    use tokio::io::AsyncReadExt;

    let mut buffer = [0u8; 4096];
    let mut data = Vec::new();
    loop {
        match stream.read(&mut buffer).await {
            Ok(0) => break,
            Ok(read) => {
                data.extend_from_slice(&buffer[..read]);
                if data
                    .windows(4)
                    .any(|window| window == b"\r\n\r\n".as_slice())
                {
                    break;
                }
                if data.len() > 16_384 {
                    break;
                }
            }
            Err(_) => return,
        }
    }

    let request = String::from_utf8_lossy(&data);
    let first_line = request.lines().next().unwrap_or_default();
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or_default();
    let target = parts.next().unwrap_or("/");

    if method != "GET" {
        write_callback_response(
            &mut stream,
            "405 Method Not Allowed",
            "text/plain",
            "Method Not Allowed",
        )
        .await;
        return;
    }

    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if path != "/auth/callback" && path != "/callback" {
        write_callback_response(&mut stream, "404 Not Found", "text/plain", "Not Found").await;
        return;
    }

    let params = parse_query_pairs(query);
    let state = params.get("state").cloned().unwrap_or_default();
    let session = sessions.lock().get(&state).cloned();
    let Some(session) = session else {
        write_callback_response(
            &mut stream,
            "400 Bad Request",
            "text/html; charset=utf-8",
            &render_result_page(false, "Session expired or invalid state."),
        )
        .await;
        return;
    };

    if let Some(error) = params.get("error") {
        let description = params
            .get("error_description")
            .cloned()
            .unwrap_or_else(|| error.clone());
        if let Some(existing) = sessions.lock().get_mut(&state) {
            existing.status = "error".to_string();
            existing.error = Some(description.clone());
        }
        write_callback_response(
            &mut stream,
            "400 Bad Request",
            "text/html; charset=utf-8",
            &render_result_page(false, &format!("Authentication failed: {description}")),
        )
        .await;
        return;
    }

    let Some(code) = params.get("code").filter(|value| !value.is_empty()) else {
        if let Some(existing) = sessions.lock().get_mut(&state) {
            existing.status = "error".to_string();
            existing.error = Some("No authorization code found in callback".to_string());
        }
        write_callback_response(
            &mut stream,
            "400 Bad Request",
            "text/html; charset=utf-8",
            &render_result_page(false, "Missing authorization code."),
        )
        .await;
        return;
    };

    match exchange_code(&http, code, &session.code_verifier, &session.redirect_uri).await {
        Ok(tokens) => {
            if let Some(existing) = sessions.lock().get_mut(&state) {
                existing.status = "done".to_string();
                existing.result = Some(tokens.clone());
            }
            write_callback_response(
                &mut stream,
                "200 OK",
                "text/html; charset=utf-8",
                &render_result_page(
                    true,
                    &format!(
                        "Connected successfully as {}! You can return to Neko-Router.",
                        tokens.email.as_deref().unwrap_or("OpenAI Account")
                    ),
                ),
            )
            .await;
        }
        Err(error) => {
            if let Some(existing) = sessions.lock().get_mut(&state) {
                existing.status = "error".to_string();
                existing.error = Some(error.clone());
            }
            write_callback_response(
                &mut stream,
                "500 Internal Server Error",
                "text/html; charset=utf-8",
                &render_result_page(false, &format!("Exchange Error: {error}")),
            )
            .await;
        }
    }
}

/// Binds the fixed Codex callback port (1455) once and serves the OAuth
/// callback until it has been idle for five minutes.
pub async fn start_callback_server(
    sessions: std::sync::Arc<parking_lot::Mutex<std::collections::HashMap<String, CodexSession>>>,
    started: std::sync::Arc<std::sync::atomic::AtomicBool>,
    http: reqwest::Client,
) -> (u16, bool, Option<String>) {
    use std::sync::atomic::Ordering;

    if started.swap(true, Ordering::SeqCst) {
        return (FIXED_PORT, true, None);
    }

    let listener = match tokio::net::TcpListener::bind(("127.0.0.1", FIXED_PORT)).await {
        Ok(listener) => listener,
        Err(error) => {
            started.store(false, Ordering::SeqCst);
            tracing::warn!("[Codex] Local callback server on port {FIXED_PORT} error: {error}");
            return (FIXED_PORT, false, Some(error.to_string()));
        }
    };

    let started_flag = started.clone();
    tokio::spawn(async move {
        let deadline = tokio::time::sleep(std::time::Duration::from_secs(300));
        tokio::pin!(deadline);
        loop {
            tokio::select! {
                _ = &mut deadline => break,
                accepted = listener.accept() => {
                    match accepted {
                        Ok((stream, _)) => {
                            tokio::spawn(serve_callback(stream, sessions.clone(), http.clone()));
                        }
                        Err(_) => break,
                    }
                }
            }
        }
        started_flag.store(false, Ordering::SeqCst);
    });

    (FIXED_PORT, true, None)
}

pub async fn refresh_token(
    http: &reqwest::Client,
    refresh_token: &str,
) -> Result<CodexTokenResult, String> {
    let form = [
        ("grant_type", "refresh_token"),
        ("client_id", CLIENT_ID),
        ("refresh_token", refresh_token),
    ];

    let response = http
        .post(TOKEN_URL)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Accept", "application/json")
        .form(&form)
        .send()
        .await
        .map_err(|error| error.to_string())?;

    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        return Err(format!(
            "OpenAI Codex token refresh failed ({status}): {text}"
        ));
    }

    let data: Value = response.json().await.map_err(|error| error.to_string())?;
    let access_token = data
        .get("access_token")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let new_refresh = data
        .get("refresh_token")
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| Some(refresh_token.to_string()));
    let id_token = data
        .get("id_token")
        .and_then(Value::as_str)
        .map(str::to_string);
    let expires_in = data.get("expires_in").and_then(Value::as_i64);

    let claims = if let Some(id) = &id_token {
        extract_jwt_claims(id)
    } else if !access_token.is_empty() {
        extract_jwt_claims(&access_token)
    } else {
        CodexClaims::default()
    };

    Ok(CodexTokenResult {
        access_token,
        refresh_token: new_refresh,
        id_token,
        expires_in,
        expires_at: expires_in
            .map(|seconds| now_ms() + seconds * 1000)
            .or(claims.exp_ms),
        email: claims.email,
        name: claims.name,
        chatgpt_account_id: claims.chatgpt_account_id,
        chatgpt_plan_type: claims.chatgpt_plan_type,
    })
}

/// Refreshes the token if it expires within 5 minutes and persists the new
/// credentials into `upstream_keys` (id-matched entry).
pub async fn ensure_access_token(
    state: &AppState,
    upstream_id: &str,
    entry: &mut UpstreamKeyEntry,
) -> String {
    let now = now_ms();
    if entry
        .expires_at
        .map(|expires_at| expires_at - now > 300_000)
        .unwrap_or(false)
    {
        return entry.key.clone();
    }

    let Some(refresh) = entry.refresh_token.clone() else {
        return entry.key.clone();
    };

    let old_key = entry.key.clone();
    match refresh_token(&state.http, &refresh).await {
        Ok(refreshed) => {
            entry.key = refreshed.access_token.clone();
            if let Some(token) = &refreshed.refresh_token {
                entry.refresh_token = Some(token.clone());
            }
            if let Some(expires_at) = refreshed.expires_at {
                entry.expires_at = Some(expires_at);
            }

            if let Err(error) = persist_entry(state, upstream_id, entry, &old_key).await {
                tracing::error!(%error, "failed to persist refreshed Codex token");
            }

            refreshed.access_token
        }
        Err(error) => {
            tracing::error!("[Codex] failed to proactively refresh token: {error}");
            entry.key.clone()
        }
    }
}

async fn persist_entry(
    state: &AppState,
    upstream_id: &str,
    entry: &UpstreamKeyEntry,
    old_key: &str,
) -> Result<(), crate::error::AppError> {
    let Some(mut upstream) = upstream_repo::find_upstream(&state.db.read, upstream_id).await?
    else {
        return Ok(());
    };

    let mut entries = parse_upstream_key_entries(upstream.api_keys.as_deref(), &upstream.api_key);
    if let Some(target) = entries
        .iter_mut()
        .find(|candidate| candidate.id == entry.id || candidate.key == old_key)
    {
        target.key = entry.key.clone();
        if let Some(refresh) = &entry.refresh_token {
            target.refresh_token = Some(refresh.clone());
        }
        if let Some(expires_at) = entry.expires_at {
            target.expires_at = Some(expires_at);
        }
    }

    upstream.api_key = entries
        .first()
        .map(|candidate| candidate.key.clone())
        .unwrap_or_else(|| upstream.api_key.clone());
    upstream.api_keys = Some(serde_json::to_string(&entries).unwrap_or_else(|_| "[]".to_string()));
    upstream.updated_at = now_ms();
    upstream_repo::update_upstream_row(&state.db.write, &upstream).await?;
    Ok(())
}

pub fn transform_chat_to_codex_responses(body: &Value, model: &str) -> Value {
    if body
        .get("input")
        .map(crate::features::providers::service::js_truthy)
        .unwrap_or(false)
    {
        let mut result = body.as_object().cloned().unwrap_or_default();
        result.insert("model".into(), json!(model));
        result.insert("stream".into(), json!(true));
        result.insert("store".into(), json!(false));
        return Value::Object(result);
    }

    let mut result = serde_json::Map::new();
    result.insert("model".into(), json!(model));
    let mut input: Vec<Value> = Vec::new();
    result.insert("stream".into(), json!(true));
    result.insert("store".into(), json!(false));

    let mut has_system_message = false;
    if let Some(messages) = body.get("messages").and_then(Value::as_array) {
        for message in messages {
            let role = message.get("role").and_then(Value::as_str).unwrap_or("");
            if role == "system" || role == "developer" {
                if !has_system_message {
                    result.insert(
                        "instructions".into(),
                        message.get("content").cloned().unwrap_or(Value::Null),
                    );
                    has_system_message = true;
                }
                continue;
            }

            if role == "user" || role == "assistant" {
                let content_type = if role == "user" {
                    "input_text"
                } else {
                    "output_text"
                };
                let text = message.get("content").map(js_string).unwrap_or_default();
                input.push(json!({
                    "type": "message",
                    "role": role,
                    "content": [{ "type": content_type, "text": text }],
                }));
            } else if role == "tool" {
                let call_id = message
                    .get("tool_call_id")
                    .and_then(Value::as_str)
                    .unwrap_or("call_default");
                let output = message.get("content").map(js_string).unwrap_or_default();
                input.push(json!({
                    "type": "function_call_output",
                    "call_id": call_id,
                    "output": output,
                }));
            }
        }
    }

    if !has_system_message {
        result.insert("instructions".into(), json!(""));
    }

    result.insert("input".into(), Value::Array(input));

    if let Some(tools) = body.get("tools").and_then(Value::as_array) {
        result.insert("tools".into(), json!(tools));
    }
    if let Some(temperature) = body.get("temperature").filter(|value| !value.is_null()) {
        result.insert("temperature".into(), temperature.clone());
    }
    if let Some(max) = body
        .get("max_completion_tokens")
        .filter(|value| !value.is_null())
        .or_else(|| body.get("max_tokens").filter(|value| !value.is_null()))
    {
        result.insert("max_output_tokens".into(), max.clone());
    }

    Value::Object(result)
}

/// Converts a Codex Responses payload into an OpenAI Chat Completions body.
pub fn convert_response_to_openai(response_data: &Value, model: &str) -> Value {
    let Some(output) = response_data.get("output").and_then(Value::as_array) else {
        return response_data.clone();
    };

    let mut text_content = String::new();
    for item in output {
        if let Some(content) = item.get("content").and_then(Value::as_array) {
            for block in content {
                if block.get("type").and_then(Value::as_str) == Some("output_text") {
                    if let Some(text) = block.get("text").and_then(Value::as_str) {
                        text_content.push_str(text);
                    }
                }
            }
        }
    }

    let usage = response_data
        .get("usage")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let input = usage
        .get("input_tokens")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let output_tokens = usage
        .get("output_tokens")
        .and_then(Value::as_i64)
        .unwrap_or(0);

    let id = response_data
        .get("id")
        .filter(|value| !value.is_null())
        .map(|value| format!("chatcmpl-{}", js_string(value)))
        .unwrap_or_else(|| format!("chatcmpl-{}", now_ms()));

    json!({
        "id": id,
        "object": "chat.completion",
        "created": now_ms() / 1000,
        "model": model,
        "choices": [{
            "index": 0,
            "message": { "role": "assistant", "content": text_content },
            "finish_reason": "stop",
        }],
        "usage": {
            "prompt_tokens": input,
            "completion_tokens": output_tokens,
            "total_tokens": input + output_tokens,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transforms_chat_body_to_responses() {
        let body = json!({
            "messages": [
                { "role": "system", "content": "be nice" },
                { "role": "user", "content": "hello" },
                { "role": "tool", "tool_call_id": "call_1", "content": "result" }
            ],
            "max_tokens": 64,
            "temperature": 0.2
        });
        let transformed = transform_chat_to_codex_responses(&body, "gpt-5");
        assert_eq!(transformed["model"], "gpt-5");
        assert_eq!(transformed["stream"], true);
        assert_eq!(transformed["store"], false);
        assert_eq!(transformed["instructions"], "be nice");
        assert_eq!(transformed["input"][0]["content"][0]["type"], "input_text");
        assert_eq!(transformed["input"][1]["type"], "function_call_output");
        assert_eq!(transformed["max_output_tokens"], 64);
        assert_eq!(transformed["temperature"], 0.2);
    }

    #[test]
    fn existing_input_is_passed_through_with_overrides() {
        let body = json!({ "input": [{ "type": "message" }], "model": "old", "store": true });
        let transformed = transform_chat_to_codex_responses(&body, "new");
        assert_eq!(transformed["model"], "new");
        assert_eq!(transformed["stream"], true);
        assert_eq!(transformed["store"], false);
    }

    #[test]
    fn converts_codex_response_to_chat_completion() {
        let response = json!({
            "id": "resp_1",
            "output": [
                { "content": [
                    { "type": "output_text", "text": "hello " },
                    { "type": "output_text", "text": "world" }
                ] }
            ],
            "usage": { "input_tokens": 3, "output_tokens": 2 }
        });
        let converted = convert_response_to_openai(&response, "gpt-5");
        assert_eq!(converted["id"], "chatcmpl-resp_1");
        assert_eq!(converted["choices"][0]["message"]["content"], "hello world");
        assert_eq!(converted["usage"]["total_tokens"], 5);
    }

    #[test]
    fn extracts_claims_from_jwt() {
        // {"https://api.openai.com/auth":{"chatgpt_account_id":"acc_1"},"email":"a@b.c","exp":100}
        let payload = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(
            json!({
                "https://api.openai.com/auth": { "chatgpt_account_id": "acc_1", "chatgpt_plan_type": "plus" },
                "https://api.openai.com/profile": { "email": "a@b.c", "name": "A" },
                "exp": 100
            })
            .to_string(),
        );
        let claims = extract_jwt_claims(&format!("header.{payload}.signature"));
        assert_eq!(claims.chatgpt_account_id.as_deref(), Some("acc_1"));
        assert_eq!(claims.email.as_deref(), Some("a@b.c"));
        assert_eq!(claims.exp_ms, Some(100_000));
    }

    #[test]
    fn pkce_challenge_is_sha256_of_verifier() {
        use sha2::{Digest, Sha256};

        let (verifier, challenge) = generate_pkce();
        assert!(verifier.len() >= 43);
        let expected = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .encode(Sha256::digest(verifier.as_bytes()));
        assert_eq!(challenge, expected);
    }

    #[test]
    fn auth_url_contains_pkce_params() {
        let url = build_auth_url("st_1", "challenge");
        assert!(url.starts_with(AUTHORIZE_URL));
        assert!(url.contains("code_challenge=challenge"));
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains("state=st_1"));
        assert!(url.contains("redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback"));
    }

    #[test]
    fn token_result_serializes_camel_case_and_skips_none() {
        let result = CodexTokenResult {
            access_token: "tok".into(),
            email: Some("a@b.c".into()),
            ..Default::default()
        };
        let value = serde_json::to_value(&result).unwrap();
        assert_eq!(value["accessToken"], "tok");
        assert_eq!(value["email"], "a@b.c");
        assert!(value.get("refreshToken").is_none());
    }
}
