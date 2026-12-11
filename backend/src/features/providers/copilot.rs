//! GitHub Copilot provider support, ported from `src/services/copilot.ts`:
//! internal session token exchange (cached), request headers and body
//! sanitization/transform.

use serde_json::{json, Value};

use crate::error::AppError;
use crate::state::AppState;

const VSCODE_VERSION: &str = "1.110.0";
const COPILOT_CHAT_VERSION: &str = "0.38.0";
const USER_AGENT: &str = "GitHubCopilotChat/0.38.0";
const API_VERSION: &str = "2025-04-01";
const INTEGRATION_ID: &str = "vscode-chat";
const COPILOT_TOKEN_URL: &str = "https://api.github.com/copilot_internal/v2/token";

/// Exchange a GitHub user token for a Copilot session token, cached until it
/// is about to expire (60s safety margin) like the TypeScript Map.
pub async fn get_internal_token(state: &AppState, github_token: &str) -> Result<String, AppError> {
    let clean_token = github_token.trim().to_string();
    let now_sec = crate::platform::util::now_ms() / 1000;

    {
        let mut cache = state.copilot_tokens.lock();
        cache.retain(|_, (_, expires_at)| *expires_at > now_sec);
        if let Some((token, expires_at)) = cache.get(&clean_token) {
            if *expires_at > now_sec + 60 {
                return Ok(token.clone());
            }
        }
    }

    let auth_header = if clean_token.starts_with("ghu_") || clean_token.starts_with("gho_") {
        format!("token {clean_token}")
    } else {
        format!("Bearer {clean_token}")
    };

    let response = state
        .http
        .get(COPILOT_TOKEN_URL)
        .header("Authorization", auth_header)
        .header("User-Agent", USER_AGENT)
        .header("Editor-Version", format!("vscode/{VSCODE_VERSION}"))
        .header(
            "Editor-Plugin-Version",
            format!("copilot-chat/{COPILOT_CHAT_VERSION}"),
        )
        .header("x-github-api-version", API_VERSION)
        .header("Accept", "application/json")
        .timeout(std::time::Duration::from_secs(15))
        .send()
        .await
        .map_err(|error| AppError::internal(error.to_string()))?;

    if !response.status().is_success() {
        let status = response.status();
        if status == 401 || status == 403 {
            return Err(AppError::unauthorized(
                "GitHub Copilot authorization failed: this GitHub account does not have an active Copilot subscription.",
            ));
        }
        let text = response.text().await.unwrap_or_default();
        return Err(AppError::internal(format!(
            "Copilot token exchange failed (HTTP {status}): {}",
            crate::features::providers::service::truncate_chars(&text, 150)
        )));
    }

    let data: Value = response
        .json()
        .await
        .map_err(|error| AppError::internal(error.to_string()))?;
    let token = data
        .get("token")
        .and_then(Value::as_str)
        .ok_or_else(|| {
            AppError::internal("Invalid response from Copilot token endpoint: no token returned")
        })?
        .to_string();
    let expires_at = data
        .get("expires_at")
        .and_then(Value::as_i64)
        .filter(|value| *value != 0)
        .unwrap_or(now_sec + 1800);

    state
        .copilot_tokens
        .lock()
        .insert(clean_token, (token.clone(), expires_at));

    Ok(token)
}

pub fn headers(internal_token: &str, is_stream: bool) -> Vec<(String, String)> {
    vec![
        ("Authorization".into(), format!("Bearer {internal_token}")),
        ("Content-Type".into(), "application/json".into()),
        ("copilot-integration-id".into(), INTEGRATION_ID.into()),
        ("editor-version".into(), format!("vscode/{VSCODE_VERSION}")),
        (
            "editor-plugin-version".into(),
            format!("copilot-chat/{COPILOT_CHAT_VERSION}"),
        ),
        ("user-agent".into(), USER_AGENT.into()),
        ("openai-intent".into(), "conversation-panel".into()),
        ("x-github-api-version".into(), API_VERSION.into()),
        ("x-request-id".into(), uuid::Uuid::new_v4().to_string()),
        (
            "x-vscode-user-agent-library-version".into(),
            "electron-fetch".into(),
        ),
        ("X-Initiator".into(), "user".into()),
        (
            "Accept".into(),
            if is_stream {
                "text/event-stream"
            } else {
                "application/json"
            }
            .into(),
        ),
    ]
}

fn serialize_text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        other => serde_json::to_string(other).unwrap_or_default(),
    }
}

pub fn sanitize_messages(body: &Value) -> Value {
    let Some(messages) = body.get("messages").and_then(Value::as_array) else {
        return body.clone();
    };

    let mut sanitized = body.as_object().cloned().unwrap_or_default();
    let sanitized_messages: Vec<Value> = messages
        .iter()
        .map(|message| {
            let content = message.get("content").cloned().unwrap_or(Value::Null);
            if !crate::features::providers::service::js_truthy(&content) {
                return message.clone();
            }
            if content.is_string() {
                return message.clone();
            }
            let Some(parts) = content.as_array() else {
                return message.clone();
            };

            let clean: Vec<Value> = parts
                .iter()
                .filter_map(|part| {
                    let part_type = part.get("type").and_then(Value::as_str).unwrap_or("");
                    if part_type == "text" || part_type == "image_url" {
                        return Some(part.clone());
                    }
                    let text = part
                        .get("text")
                        .or_else(|| part.get("content"))
                        .cloned()
                        .unwrap_or_else(|| {
                            Value::String(serde_json::to_string(part).unwrap_or_default())
                        });
                    let text = serialize_text(&text);
                    Some(json!({ "type": "text", "text": text }))
                })
                .filter(|part| part.get("text").map(|t| t != "").unwrap_or(true))
                .collect();

            let mut next = message.as_object().cloned().unwrap_or_default();
            next.insert(
                "content".into(),
                if clean.is_empty() {
                    Value::Null
                } else {
                    Value::Array(clean)
                },
            );
            Value::Object(next)
        })
        .collect();

    sanitized.insert("messages".into(), Value::Array(sanitized_messages));
    Value::Object(sanitized)
}

pub fn transform_request_body(body: &Value, model: &str) -> Value {
    let mut transformed = sanitize_messages(body);
    let lower = model.to_lowercase();
    let is_reasoning_model = lower.contains("gpt-5")
        || lower.contains("o1-")
        || lower.contains("o3-")
        || lower.contains("o4-");

    if let Some(object) = transformed.as_object_mut() {
        if is_reasoning_model && object.get("max_tokens").is_some() {
            if let Some(value) = object.remove("max_tokens") {
                object.insert("max_completion_tokens".into(), value);
            }
        }
        if object.get("reasoning_effort").and_then(Value::as_str) == Some("none") {
            object.remove("reasoning_effort");
        }
    }

    transformed
}

pub const GITHUB_CLIENT_ID: &str = "Iv1.b507a08c87ecfe98";
pub const DEVICE_CODE_URL: &str = "https://github.com/login/device/code";
pub const GITHUB_TOKEN_URL: &str = "https://github.com/login/oauth/access_token";
pub const USER_INFO_URL: &str = "https://api.github.com/user";
pub const OAUTH_SCOPES: &str = "read:user";

const LAST_POLL_TTL_MS: i64 = 15 * 60 * 1000;

/// Starts a GitHub device-code flow for Copilot login.
pub async fn request_github_device_code(http: &reqwest::Client) -> Result<Value, String> {
    let response = http
        .post(DEVICE_CODE_URL)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Accept", "application/json")
        .header("User-Agent", USER_AGENT)
        .form(&[("client_id", GITHUB_CLIENT_ID), ("scope", OAUTH_SCOPES)])
        .timeout(std::time::Duration::from_secs(12))
        .send()
        .await
        .map_err(|error| error.to_string())?;

    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        return Err(format!(
            "Device code request failed (HTTP {status}): {text}"
        ));
    }

    let data: Value = response.json().await.map_err(|error| error.to_string())?;
    let device_code = data
        .get("device_code")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let user_code = data
        .get("user_code")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if device_code.is_empty() || user_code.is_empty() {
        return Err("Invalid response from GitHub device code endpoint".to_string());
    }

    Ok(json!({
        "device_code": device_code,
        "user_code": user_code,
        "verification_uri": data
            .get("verification_uri")
            .and_then(Value::as_str)
            .unwrap_or("https://github.com/login/device"),
        "expires_in": data.get("expires_in").and_then(Value::as_i64).unwrap_or(900),
        "interval": data.get("interval").and_then(Value::as_i64).unwrap_or(5),
    }))
}

fn set_last_poll(state: &AppState, device_code: &str, value: &Value) {
    let now = crate::platform::util::now_ms();
    let mut map = state.copilot_polls.lock();
    map.retain(|_, (time, _)| now - *time <= LAST_POLL_TTL_MS);
    map.insert(device_code.to_string(), (now, value.clone()));
}

async fn fetch_github_user(http: &reqwest::Client, token: &str) -> (String, String) {
    let mut username = "GitHub User".to_string();
    let mut avatar_url = String::new();

    for authorization in [format!("Bearer {token}"), format!("token {token}")] {
        let response = http
            .get(USER_INFO_URL)
            .header("Authorization", authorization)
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", "Neko-Router-OAuth/1.0")
            .header("x-github-api-version", "2022-11-28")
            .timeout(std::time::Duration::from_secs(5))
            .send()
            .await;

        if let Ok(response) = response {
            if response.status().is_success() {
                if let Ok(data) = response.json::<Value>().await {
                    if let Some(login) = data.get("login").and_then(Value::as_str) {
                        username = login.to_string();
                    }
                    if let Some(url) = data.get("avatar_url").and_then(Value::as_str) {
                        avatar_url = url.to_string();
                    }
                }
                break;
            }
        }
    }

    (username, avatar_url)
}

/// Polls GitHub's token endpoint for the device-code flow. Results are cached
/// for 4.8s per device code so GitHub's `slow_down` rate limit is not tripped.
pub async fn poll_github_device_token(state: &AppState, device_code: &str) -> Value {
    let now = crate::platform::util::now_ms();
    let cached = {
        let mut map = state.copilot_polls.lock();
        map.retain(|_, (time, _)| now - *time <= LAST_POLL_TTL_MS);
        map.get(device_code).cloned()
    };
    if let Some((time, result)) = cached {
        if now - time < 4800 {
            return result;
        }
    }

    let response = state
        .http
        .post(GITHUB_TOKEN_URL)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Accept", "application/json")
        .header("User-Agent", USER_AGENT)
        .form(&[
            ("client_id", GITHUB_CLIENT_ID),
            ("device_code", device_code),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ])
        .timeout(std::time::Duration::from_secs(12))
        .send()
        .await;

    let response = match response {
        Ok(response) => response,
        Err(error) => return json!({ "status": "error", "error": error.to_string() }),
    };
    let http_status = response.status();
    let raw = response.text().await.unwrap_or_default();
    let data: Value = match serde_json::from_str(&raw) {
        Ok(value) => value,
        Err(_) => {
            return json!({
                "status": "error",
                "error": if raw.is_empty() { format!("HTTP {http_status}") } else { raw },
            })
        }
    };

    if let Some(error) = data.get("error").and_then(Value::as_str) {
        return match error {
            "authorization_pending" => {
                let result = json!({
                    "status": "pending",
                    "interval": data.get("interval").and_then(Value::as_i64).unwrap_or(5),
                });
                set_last_poll(state, device_code, &result);
                result
            }
            "slow_down" => {
                let interval = data.get("interval").and_then(Value::as_i64).unwrap_or(10);
                let result = json!({ "status": "slow_down", "interval": interval });
                set_last_poll(state, device_code, &result);
                result
            }
            "expired_token" => {
                state.copilot_polls.lock().remove(device_code);
                json!({
                    "status": "expired",
                    "error": "Device code expired. Please request a new code.",
                })
            }
            "access_denied" => {
                state.copilot_polls.lock().remove(device_code);
                json!({ "status": "error", "error": "Authorization was denied by the user." })
            }
            other => json!({
                "status": "error",
                "error": data
                    .get("error_description")
                    .and_then(Value::as_str)
                    .unwrap_or(other),
            }),
        };
    }

    if let Some(token) = data.get("access_token").and_then(Value::as_str) {
        state.copilot_polls.lock().remove(device_code);
        let (username, avatar_url) = fetch_github_user(&state.http, token).await;
        return json!({
            "status": "success",
            "accessToken": token,
            "username": username,
            "avatarUrl": avatar_url,
            "copilotActive": true,
        });
    }

    let result = json!({ "status": "pending", "interval": 5 });
    set_last_poll(state, device_code, &result);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reasoning_models_swap_max_tokens() {
        let body = json!({ "max_tokens": 100, "messages": [] });
        let transformed = transform_request_body(&body, "gpt-5.2");
        assert_eq!(transformed["max_completion_tokens"], 100);
        assert!(transformed.get("max_tokens").is_none());

        let transformed = transform_request_body(&body, "gpt-4o");
        assert_eq!(transformed["max_tokens"], 100);
    }

    #[test]
    fn non_text_parts_are_serialized_as_text() {
        let body = json!({
            "messages": [{
                "role": "user",
                "content": [
                    { "type": "text", "text": "hello" },
                    { "type": "tool_use", "id": "t1", "name": "x", "input": {} },
                ],
            }],
        });
        let sanitized = sanitize_messages(&body);
        let content = sanitized["messages"][0]["content"].as_array().unwrap();
        assert_eq!(content[0]["type"], "text");
        assert_eq!(content[1]["type"], "text");
        assert!(content[1]["text"].as_str().unwrap().contains("tool_use"));
    }

    #[test]
    fn empty_sanitized_content_becomes_null() {
        let body = json!({
            "messages": [{ "role": "user", "content": [{ "type": "thinking", "text": "" }] }],
        });
        let sanitized = sanitize_messages(&body);
        assert!(sanitized["messages"][0]["content"].is_null());
    }

    #[test]
    fn headers_include_integration_fields() {
        let headers = headers("tok", true);
        let map: std::collections::HashMap<_, _> = headers.into_iter().collect();
        assert_eq!(map.get("Accept").unwrap(), "text/event-stream");
        assert_eq!(map.get("copilot-integration-id").unwrap(), "vscode-chat");
    }

    #[test]
    fn reasoning_effort_none_is_stripped() {
        let body = json!({ "reasoning_effort": "none", "messages": [] });
        let transformed = transform_request_body(&body, "gpt-4o");
        assert!(transformed.get("reasoning_effort").is_none());
    }
}
