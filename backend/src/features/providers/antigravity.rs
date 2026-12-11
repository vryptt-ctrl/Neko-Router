//! Antigravity (Google OAuth) provider support, ported from
//! `src/services/antigravity.ts`: token refresh/persistence and headers.

use serde_json::{json, Value};

use crate::config::Config;
use crate::features::providers::repo as upstream_repo;
use crate::features::providers::service::{parse_upstream_key_entries, UpstreamKeyEntry};
use crate::platform::util::now_ms;
use crate::state::AppState;

pub const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
pub const USER_AGENT: &str = "antigravity/ide/2.11.0 darwin/arm64";

const CLIENT_ID_LITERAL: &str =
    "moc.tnetnocresuelgoog.sppa.pe304g4hjolotv532ercl12h2nisshmt-1950606001701";
const CLIENT_SECRET_LITERAL: &str = "fADq6z4CXs8BLm1JLdL684RWF85K-XPSCOG";

fn reverse(value: &str) -> String {
    value.chars().rev().collect()
}

pub fn client_id(config: &Config) -> String {
    if config.antigravity_client_id.is_empty() {
        reverse(CLIENT_ID_LITERAL)
    } else {
        config.antigravity_client_id.clone()
    }
}

pub fn client_secret(config: &Config) -> String {
    if config.antigravity_client_secret.is_empty() {
        reverse(CLIENT_SECRET_LITERAL)
    } else {
        config.antigravity_client_secret.clone()
    }
}

pub fn headers(access_token: &str, is_stream: bool) -> Vec<(String, String)> {
    vec![
        ("Authorization".into(), format!("Bearer {access_token}")),
        ("Content-Type".into(), "application/json".into()),
        ("User-Agent".into(), USER_AGENT.into()),
        ("x-request-source".into(), "local".into()),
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

async fn refresh_token(
    http: &reqwest::Client,
    config: &Config,
    refresh_token: &str,
) -> Result<(String, Option<i64>), String> {
    let form = [
        ("grant_type", "refresh_token".to_string()),
        ("client_id", client_id(config)),
        ("client_secret", client_secret(config)),
        ("refresh_token", refresh_token.to_string()),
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
        let text = response.text().await.unwrap_or_default();
        return Err(format!("Failed to refresh Antigravity token: {text}"));
    }

    let data: Value = response.json().await.map_err(|error| error.to_string())?;
    let access_token = data
        .get("access_token")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let expires_in = data.get("expires_in").and_then(Value::as_i64);

    Ok((access_token, expires_in))
}

pub async fn ensure_access_token(
    state: &AppState,
    upstream_id: &str,
    entry: &mut UpstreamKeyEntry,
) -> String {
    if entry.refresh_token.is_none() {
        return entry.key.clone();
    }

    let now_sec = now_ms() / 1000;
    let expires_at_sec = entry.expires_at.map(|value| value / 1000).unwrap_or(0);
    if expires_at_sec != 0 && expires_at_sec > now_sec + 120 {
        return entry.key.clone();
    }

    force_refresh(state, upstream_id, entry).await
}

pub async fn force_refresh(
    state: &AppState,
    upstream_id: &str,
    entry: &mut UpstreamKeyEntry,
) -> String {
    let Some(refresh) = entry.refresh_token.clone() else {
        return entry.key.clone();
    };

    match refresh_token(&state.http, &state.config, &refresh).await {
        Ok((access_token, expires_in)) => {
            let expires_at = now_ms() + expires_in.unwrap_or(3600) * 1000;
            entry.key = access_token.clone();
            entry.expires_at = Some(expires_at);

            if let Err(error) = persist_entry(state, upstream_id, entry).await {
                tracing::error!(%error, "failed to persist refreshed Antigravity token");
            }

            access_token
        }
        Err(error) => {
            tracing::error!("Failed to auto-refresh Antigravity token: {error}");
            entry.key.clone()
        }
    }
}

async fn persist_entry(
    state: &AppState,
    upstream_id: &str,
    entry: &UpstreamKeyEntry,
) -> Result<(), crate::error::AppError> {
    let Some(mut upstream) = upstream_repo::find_upstream(&state.db.read, upstream_id).await?
    else {
        return Ok(());
    };

    let mut entries = parse_upstream_key_entries(upstream.api_keys.as_deref(), &upstream.api_key);
    if let Some(target) = entries
        .iter_mut()
        .find(|candidate| candidate.id == entry.id || candidate.key == entry.key)
    {
        target.key = entry.key.clone();
        target.expires_at = entry.expires_at;
    }

    upstream.api_key = entries
        .iter()
        .find(|candidate| candidate.is_active)
        .or_else(|| entries.first())
        .map(|candidate| candidate.key.clone())
        .unwrap_or_else(|| entry.key.clone());
    upstream.api_keys = Some(serde_json::to_string(&entries).unwrap_or_else(|_| "[]".to_string()));
    upstream.updated_at = now_ms();
    upstream_repo::update_upstream_row(&state.db.write, &upstream).await?;
    Ok(())
}

pub const AUTHORIZE_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
pub const USER_INFO_URL: &str = "https://www.googleapis.com/oauth2/v1/userinfo";
pub const REDIRECT_URI: &str = "http://localhost:51121/oauth-callback";
pub const LOAD_CODE_ASSIST_ENDPOINT: &str =
    "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist";
pub const SCOPES: [&str; 5] = [
    "https://www.googleapis.com/auth/cloud-platform",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
    "https://www.googleapis.com/auth/cclog",
    "https://www.googleapis.com/auth/experimentsandconfigs",
];

pub fn client_metadata() -> Value {
    json!({ "ideType": 9, "platform": 5, "pluginType": 2 })
}

fn build_auth_url_with(client_id: &str, redirect_uri: &str, state: &str) -> String {
    let params = [
        ("client_id", client_id.to_string()),
        ("response_type", "code".to_string()),
        ("redirect_uri", redirect_uri.to_string()),
        ("scope", SCOPES.join(" ")),
        ("state", state.to_string()),
        ("access_type", "offline".to_string()),
        ("prompt", "consent".to_string()),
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

pub fn build_auth_url(config: &Config, redirect_uri: &str, state: &str) -> String {
    build_auth_url_with(&client_id(config), redirect_uri, state)
}

async fn fetch_google_profile(http: &reqwest::Client, token: &str) -> (String, String, String) {
    let response = http
        .get(format!("{USER_INFO_URL}?alt=json"))
        .header("Authorization", format!("Bearer {token}"))
        .header("x-request-source", "local")
        .timeout(std::time::Duration::from_secs(6))
        .send()
        .await;

    if let Ok(response) = response {
        if response.status().is_success() {
            if let Ok(info) = response.json::<Value>().await {
                let email = info
                    .get("email")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let name = info
                    .get("name")
                    .and_then(Value::as_str)
                    .filter(|value| !value.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| email.clone());
                let avatar = info
                    .get("picture")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                return (email, name, avatar);
            }
        }
    }

    (String::new(), String::new(), String::new())
}

async fn fetch_project_id(http: &reqwest::Client, token: &str) -> String {
    let response = http
        .post(LOAD_CODE_ASSIST_ENDPOINT)
        .header("Authorization", format!("Bearer {token}"))
        .header("Content-Type", "application/json")
        .header("User-Agent", USER_AGENT)
        .header("x-request-source", "local")
        .json(&json!({ "metadata": client_metadata() }))
        .timeout(std::time::Duration::from_secs(6))
        .send()
        .await;

    if let Ok(response) = response {
        if response.status().is_success() {
            if let Ok(data) = response.json::<Value>().await {
                match data.get("cloudaicompanionProject") {
                    Some(Value::String(project)) => return project.clone(),
                    Some(Value::Object(project)) => {
                        return project
                            .get("id")
                            .and_then(Value::as_str)
                            .unwrap_or_default()
                            .to_string()
                    }
                    _ => {}
                }
            }
        }
    }

    String::new()
}

/// Exchanges an authorization code (or a pasted callback URL / `ya29.` access
/// token) for Antigravity credentials plus the Google profile and project id.
pub async fn exchange_code(
    state: &AppState,
    raw_input: &str,
    redirect_uri: &str,
) -> Result<Value, String> {
    let code = crate::platform::util::extract_oauth_code(raw_input);
    let effective_redirect = if redirect_uri.trim().is_empty() {
        REDIRECT_URI
    } else {
        redirect_uri.trim()
    };

    if code.starts_with("ya29.") {
        let access_token = code;
        let (email, name, avatar_url) = fetch_google_profile(&state.http, &access_token).await;
        let project_id = fetch_project_id(&state.http, &access_token).await;
        return Ok(json!({
            "accessToken": access_token,
            "email": email,
            "name": name,
            "avatarUrl": avatar_url,
            "projectId": project_id,
        }));
    }

    let form = [
        ("grant_type", "authorization_code".to_string()),
        ("client_id", client_id(&state.config)),
        ("client_secret", client_secret(&state.config)),
        ("code", code),
        ("redirect_uri", effective_redirect.to_string()),
    ];

    let response = state
        .http
        .post(TOKEN_URL)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Accept", "application/json")
        .form(&form)
        .timeout(std::time::Duration::from_secs(15))
        .send()
        .await
        .map_err(|error| error.to_string())?;

    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        return Err(format!("Token exchange failed (HTTP {status}): {text}"));
    }

    let tokens: Value = response.json().await.map_err(|error| error.to_string())?;
    let access_token = tokens
        .get("access_token")
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "No access_token returned in exchange response".to_string())?
        .to_string();

    let (email, name, avatar_url) = fetch_google_profile(&state.http, &access_token).await;
    let project_id = fetch_project_id(&state.http, &access_token).await;

    let mut result = serde_json::Map::new();
    result.insert("accessToken".into(), json!(access_token));
    if let Some(refresh) = tokens.get("refresh_token").and_then(Value::as_str) {
        result.insert("refreshToken".into(), json!(refresh));
    }
    if let Some(expires_in) = tokens.get("expires_in").and_then(Value::as_i64) {
        result.insert("expiresIn".into(), json!(expires_in));
    }
    result.insert("email".into(), json!(email));
    result.insert("name".into(), json!(name));
    result.insert("avatarUrl".into(), json!(avatar_url));
    result.insert("projectId".into(), json!(project_id));

    Ok(Value::Object(result))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auth_url_contains_expected_params() {
        let url = build_auth_url_with("cid", "http://localhost/cb", "st_1");
        assert!(url.starts_with(AUTHORIZE_URL));
        assert!(url.contains("client_id=cid"));
        assert!(url.contains("redirect_uri=http%3A%2F%2Flocalhost%2Fcb"));
        assert!(url.contains("state=st_1"));
        assert!(url.contains("access_type=offline"));
        assert!(url.contains("prompt=consent"));
    }

    #[test]
    fn headers_match_typescript_shape() {
        let headers = headers("token", true);
        let map: std::collections::HashMap<_, _> = headers.into_iter().collect();
        assert_eq!(map.get("Authorization").unwrap(), "Bearer token");
        assert_eq!(map.get("Accept").unwrap(), "text/event-stream");
        assert_eq!(map.get("x-request-source").unwrap(), "local");
    }

    #[test]
    fn reversed_literals_roundtrip() {
        assert_eq!(reverse(&reverse(CLIENT_ID_LITERAL)), CLIENT_ID_LITERAL);
        // Reversing moves the literal's tail to the front.
        assert!(reverse(CLIENT_ID_LITERAL).starts_with("1071"));
    }
}
