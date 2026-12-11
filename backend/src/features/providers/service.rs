//! Upstream provider parsing/serialization helpers, ported from
//! `src/services/router.ts` and `src/services/upstream-utils.ts`.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::providers::repo as upstream_repo;
use crate::platform::db::models::UpstreamKey;
use crate::platform::db::Databases;
use crate::platform::util::{js_string, now_ms};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpstreamKeyEntry {
    pub id: String,
    pub name: String,
    pub key: String,
    pub is_active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MaskedKeyEntry {
    pub id: String,
    pub name: String,
    pub masked_key: String,
    pub is_active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<i64>,
}

impl From<&UpstreamKeyEntry> for MaskedKeyEntry {
    fn from(entry: &UpstreamKeyEntry) -> Self {
        Self {
            id: entry.id.clone(),
            name: entry.name.clone(),
            masked_key: mask_key(&entry.key),
            is_active: entry.is_active,
            created_at: entry.created_at,
        }
    }
}

fn is_placeholder(key: &str) -> bool {
    key == "bb-default" || key == "sk-bb-placeholder"
}

fn last_chars(value: &str, count: usize) -> String {
    let chars: Vec<char> = value.chars().collect();
    let start = chars.len().saturating_sub(count);
    chars[start..].iter().collect()
}

fn as_optional_i64(value: Option<&Value>) -> Option<i64> {
    value
        .and_then(Value::as_i64)
        .or_else(|| value.and_then(Value::as_f64).map(|v| v as i64))
}

fn as_optional_string(value: Option<&Value>) -> Option<String> {
    value.and_then(Value::as_str).map(str::to_string)
}

pub fn parse_upstream_key_entries(
    api_keys_json: Option<&str>,
    fallback_key: &str,
) -> Vec<UpstreamKeyEntry> {
    if let Some(raw) = api_keys_json {
        if let Ok(Value::Array(items)) = serde_json::from_str::<Value>(raw) {
            let mut result = Vec::new();
            for (index, item) in items.iter().enumerate() {
                match item {
                    Value::String(value) => {
                        let trimmed = value.trim();
                        if !trimmed.is_empty() && !is_placeholder(trimmed) {
                            result.push(UpstreamKeyEntry {
                                id: format!("key_{}_{}", index + 1, last_chars(trimmed, 4)),
                                name: format!("API Key #{}", index + 1),
                                key: trimmed.to_string(),
                                is_active: true,
                                created_at: None,
                                refresh_token: None,
                                expires_at: None,
                            });
                        }
                    }
                    Value::Object(map) => {
                        let key_val = map
                            .get("key")
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .unwrap_or("");
                        if key_val.is_empty() || is_placeholder(key_val) {
                            continue;
                        }
                        let id = map
                            .get("id")
                            .and_then(Value::as_str)
                            .filter(|value| !value.is_empty())
                            .map(str::to_string)
                            .unwrap_or_else(|| {
                                format!("key_{}_{}", index + 1, last_chars(key_val, 4))
                            });
                        let name = map
                            .get("name")
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .filter(|value| !value.is_empty())
                            .map(str::to_string)
                            .unwrap_or_else(|| format!("API Key #{}", index + 1));
                        result.push(UpstreamKeyEntry {
                            id,
                            name,
                            key: key_val.to_string(),
                            is_active: map.get("isActive").and_then(Value::as_bool).unwrap_or(true),
                            created_at: as_optional_i64(map.get("createdAt")),
                            refresh_token: as_optional_string(map.get("refreshToken")),
                            expires_at: as_optional_i64(map.get("expiresAt")),
                        });
                    }
                    _ => {}
                }
            }
            return result;
        }
    }

    let fallback = fallback_key.trim();
    if !fallback.is_empty() && !is_placeholder(fallback) {
        return vec![UpstreamKeyEntry {
            id: "key_primary".to_string(),
            name: "Primary Key".to_string(),
            key: fallback.to_string(),
            is_active: true,
            created_at: None,
            refresh_token: None,
            expires_at: None,
        }];
    }

    Vec::new()
}

pub fn parse_upstream_models(models_json: Option<&str>) -> Vec<Value> {
    let Some(raw) = models_json else {
        return Vec::new();
    };
    match serde_json::from_str::<Value>(raw) {
        Ok(Value::Array(items)) => items,
        _ => Vec::new(),
    }
}

/// JavaScript truthiness, needed because `m.enabled` is checked with `if`
/// rather than a strict boolean comparison.
pub fn js_truthy(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(value) => *value,
        Value::Number(number) => number
            .as_f64()
            .map(|value| value != 0.0 && !value.is_nan())
            .unwrap_or(false),
        Value::String(value) => !value.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

pub fn model_enabled(model: &Value) -> bool {
    model.get("enabled").map(js_truthy).unwrap_or(false)
}

/// Parses a JSON string array of provider ids, matching the TypeScript
/// `parseAllowedProviders` (invalid JSON or non-arrays become `[]`).
pub fn parse_allowed_providers(raw: Option<&str>) -> Vec<String> {
    let Some(raw) = raw else {
        return Vec::new();
    };
    match serde_json::from_str::<Value>(raw) {
        Ok(Value::Array(items)) => items
            .into_iter()
            .map(|item| match item {
                Value::String(value) => value,
                other => other.to_string(),
            })
            .collect(),
        _ => Vec::new(),
    }
}

pub fn mask_key(key: &str) -> String {
    if key.is_empty() {
        return "******".to_string();
    }
    let trimmed = key.trim();
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() <= 8 {
        return "******".to_string();
    }
    let head: String = chars[..6].iter().collect();
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("{head}...{tail}")
}

pub fn truncate_chars(value: &str, max: usize) -> String {
    value.chars().take(max).collect()
}

pub const CLAUDE_DEFAULT_MODELS: [&str; 9] = [
    "claude-3-7-sonnet-20250219",
    "claude-3-5-sonnet-20241022",
    "claude-3-5-haiku-20241022",
    "claude-3-opus-20240229",
    "claude-3-sonnet-20240229",
    "claude-3-haiku-20240307",
    "claude-2.1",
    "claude-2.0",
    "claude-instant-1.2",
];

pub const CODEX_DEFAULT_MODELS: [&str; 12] = [
    "gpt-5.4",
    "gpt-5.4-mini",
    "gpt-5.5",
    "gpt-5.6-sol",
    "gpt-5.6-terra",
    "gpt-5.6-luna",
    "gpt-6-astra",
    "gpt-5.3-codex-spark",
    "o3-mini",
    "o1",
    "gpt-4o",
    "gpt-4o-mini",
];

pub const COPILOT_DEFAULT_MODELS: [&str; 15] = [
    "gpt-4o",
    "gpt-4o-mini",
    "gpt-4.1",
    "gpt-5.2",
    "gpt-5.4",
    "claude-3.5-sonnet",
    "claude-3.7-sonnet",
    "claude-haiku-4.5",
    "claude-sonnet-4.5",
    "claude-opus-4.5",
    "gemini-2.5-pro",
    "gemini-3-flash-preview",
    "o1",
    "o1-mini",
    "o3-mini",
];

pub const ANTIGRAVITY_DEFAULT_MODELS: [&str; 17] = [
    "gemini-3.8-flash-high",
    "gemini-3.8-flash-medium",
    "gemini-3.8-flash-low",
    "gemini-3.8-flash",
    "gemini-3.7-flash-high",
    "gemini-3.7-flash-medium",
    "gemini-3.7-flash-low",
    "gemini-3.6-flash-high",
    "gemini-3.6-flash-medium",
    "gemini-3.6-flash-low",
    "gemini-3.5-flash-high",
    "gemini-3.1-pro-low",
    "claude-sonnet-4-6",
    "claude-opus-4-6-thinking",
    "gpt-oss-120b-medium",
    "gemini-3-flash",
    "gemini-3.1-flash-image",
];

pub fn base_url(upstream: &UpstreamKey) -> String {
    if let Some(url) = &upstream.base_url {
        let trimmed = url.trim();
        if !trimmed.is_empty() {
            return trimmed.trim_end_matches('/').to_string();
        }
    }
    if upstream.provider == "openai" {
        "https://api.openai.com/v1".to_string()
    } else {
        "https://api.anthropic.com".to_string()
    }
}

fn id_name_pairs(ids: &[&str]) -> Vec<(String, String)> {
    ids.iter()
        .map(|id| (id.to_string(), id.to_string()))
        .collect()
}

/// GitHub Copilot model discovery: exchange the GitHub token for a Copilot
/// internal token, then list chat-capable models.
pub async fn fetch_copilot_live_models(
    http: &reqwest::Client,
    github_token: &str,
) -> Result<Vec<(String, String)>, String> {
    use std::time::Duration;

    let auth = if github_token.starts_with("ghu_") || github_token.starts_with("gho_") {
        format!("token {github_token}")
    } else {
        format!("Bearer {github_token}")
    };

    let response = http
        .get("https://api.github.com/copilot_internal/v2/token")
        .header("Authorization", auth)
        .header("User-Agent", "GitHubCopilotChat/0.38.0")
        .header("Editor-Version", "vscode/1.110.0")
        .header("Editor-Plugin-Version", "copilot-chat/0.38.0")
        .header("x-github-api-version", "2025-04-01")
        .header("Accept", "application/json")
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|error| error.to_string())?;

    if !response.status().is_success() {
        let status = response.status();
        if status == 401 || status == 403 {
            return Err(
                "GitHub Copilot authorization failed: no active Copilot subscription".to_string(),
            );
        }
        return Err(format!("Copilot token exchange failed (HTTP {status})"));
    }

    let data: Value = response.json().await.map_err(|error| error.to_string())?;
    let internal = data
        .get("token")
        .and_then(Value::as_str)
        .ok_or_else(|| {
            "Invalid response from Copilot token endpoint: no token returned".to_string()
        })?
        .to_string();

    let response = http
        .get("https://api.githubcopilot.com/models")
        .header("Authorization", format!("Bearer {internal}"))
        .header("Content-Type", "application/json")
        .header("copilot-integration-id", "vscode-chat")
        .header("editor-version", "vscode/1.110.0")
        .header("editor-plugin-version", "copilot-chat/0.38.0")
        .header("user-agent", "GitHubCopilotChat/0.38.0")
        .header("x-github-api-version", "2025-04-01")
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|error| error.to_string())?;

    if !response.status().is_success() {
        return Err(format!(
            "Copilot /models returned HTTP {}",
            response.status()
        ));
    }

    let data: Value = response.json().await.map_err(|error| error.to_string())?;
    let raw = data
        .get("data")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let mut seen = std::collections::HashSet::new();
    let mut models = Vec::new();
    for model in raw {
        if model
            .get("capabilities")
            .and_then(|caps| caps.get("type"))
            .and_then(Value::as_str)
            != Some("chat")
        {
            continue;
        }
        if model
            .get("policy")
            .and_then(|policy| policy.get("state"))
            .and_then(Value::as_str)
            == Some("disabled")
        {
            continue;
        }
        let Some(id) = model.get("id").and_then(Value::as_str) else {
            continue;
        };
        if !seen.insert(id.to_string()) {
            continue;
        }
        let name = model
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or(id)
            .to_string();
        models.push((id.to_string(), name));
    }

    Ok(if models.is_empty() {
        id_name_pairs(&COPILOT_DEFAULT_MODELS)
    } else {
        models
    })
}

/// Antigravity model discovery; always falls back to the default catalog.
pub async fn fetch_antigravity_live_models(
    http: &reqwest::Client,
    access_token: &str,
) -> Vec<(String, String)> {
    use std::time::Duration;

    let response = http
        .post("https://cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels")
        .header("Authorization", format!("Bearer {access_token}"))
        .header("Content-Type", "application/json")
        .header("User-Agent", "antigravity/ide/2.11.0 darwin/arm64")
        .header("x-request-source", "local")
        .header("Accept", "application/json")
        .json(&json!({ "metadata": { "ideType": 9, "platform": 5, "pluginType": 2 } }))
        .timeout(Duration::from_secs(8))
        .send()
        .await;

    if let Ok(response) = response {
        if response.status().is_success() {
            if let Ok(data) = response.json::<Value>().await {
                if let Some(models) = data.get("models").and_then(Value::as_array) {
                    let mut result = Vec::new();
                    for model in models {
                        let id = model
                            .get("id")
                            .or_else(|| model.get("name"))
                            .map(js_string)
                            .unwrap_or_default();
                        if id.is_empty() {
                            continue;
                        }
                        let name = model
                            .get("displayName")
                            .or_else(|| model.get("name"))
                            .map(js_string)
                            .filter(|value| !value.is_empty())
                            .unwrap_or_else(|| id.clone());
                        result.push((id, name));
                    }
                    if !result.is_empty() {
                        return result;
                    }
                }
            }
        }
    }

    id_name_pairs(&ANTIGRAVITY_DEFAULT_MODELS)
}

/// BandelBanget live model catalog.
pub async fn fetch_bandelbanget_models(http: &reqwest::Client) -> Result<Vec<Value>, String> {
    use std::time::Duration;

    let response = http
        .get("https://bandelbanget.xyz/v1/models")
        .header("Accept", "application/json")
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|error| error.to_string())?;

    if !response.status().is_success() {
        return Err(format!(
            "Failed to fetch models: HTTP {}",
            response.status()
        ));
    }

    let data: Value = response.json().await.map_err(|error| error.to_string())?;
    let items = data
        .get("data")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    Ok(items
        .into_iter()
        .map(|model| {
            let id = model.get("id").map(js_string).unwrap_or_default();
            json!({
                "id": id,
                "name": id,
                "enabled": model.get("enabled").map(js_truthy).unwrap_or(false),
            })
        })
        .collect())
}

/// Port of `testSingleKey` from `src/services/upstream-utils.ts`.
pub async fn test_single_key(
    http: &reqwest::Client,
    provider: &str,
    base_url: Option<&str>,
    key: &str,
) -> Value {
    use std::time::{Duration, Instant};

    let started = Instant::now();
    let elapsed_ms = |started: Instant| started.elapsed().as_millis() as i64;

    let effective_base = base_url
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| value.trim_end_matches('/').to_string())
        .unwrap_or_else(|| {
            if provider == "openai" {
                "https://api.openai.com/v1".to_string()
            } else {
                "https://api.anthropic.com".to_string()
            }
        });

    let is_copilot = key.starts_with("ghu_")
        || key.starts_with("gho_")
        || effective_base.contains("githubcopilot.com");

    if is_copilot && (key.starts_with("ghu_") || key.starts_with("gho_")) {
        let response = http
            .get("https://api.github.com/copilot_internal/v2/token")
            .header("Authorization", format!("token {key}"))
            .header("User-Agent", "GitHubCopilotChat/0.38.0")
            .header("Editor-Version", "vscode/1.110.0")
            .header("Editor-Plugin-Version", "copilot-chat/0.38.0")
            .header("x-github-api-version", "2025-04-01")
            .header("Accept", "application/json")
            .timeout(Duration::from_secs(10))
            .send()
            .await;

        let latency_ms = elapsed_ms(started);
        return match response {
            Ok(res) if res.status().is_success() => json!({
                "success": true,
                "latencyMs": latency_ms,
                "message": "GitHub Copilot token is active and valid!",
            }),
            Ok(res) if res.status() == 401 || res.status() == 403 => json!({
                "success": false,
                "latencyMs": latency_ms,
                "error": "This GitHub account does not have an active GitHub Copilot subscription.",
            }),
            Ok(res) => json!({
                "success": false,
                "latencyMs": latency_ms,
                "error": format!("HTTP {}: Failed to verify GitHub Copilot token", res.status()),
            }),
            Err(error) => json!({
                "success": false,
                "latencyMs": latency_ms,
                "error": if error.is_timeout() { "Connection to GitHub timed out".to_string() } else { error.to_string() },
            }),
        };
    }

    let is_antigravity = key.starts_with("ya29.")
        || effective_base.contains("cloudcode-pa.googleapis.com")
        || effective_base.contains("daily-cloudcode-pa.googleapis.com");

    if is_antigravity {
        let response = http
            .get("https://www.googleapis.com/oauth2/v1/userinfo?alt=json")
            .header("Authorization", format!("Bearer {key}"))
            .header("x-request-source", "local")
            .timeout(Duration::from_secs(10))
            .send()
            .await;

        let latency_ms = elapsed_ms(started);
        return match response {
            Ok(res) if res.status().is_success() => {
                let info: Value = res.json().await.unwrap_or_default();
                let who = info
                    .get("email")
                    .or_else(|| info.get("name"))
                    .and_then(Value::as_str)
                    .unwrap_or("Authenticated");
                json!({
                    "success": true,
                    "latencyMs": latency_ms,
                    "message": format!("Antigravity Google account active! ({who})"),
                })
            }
            Ok(res) => json!({
                "success": false,
                "latencyMs": latency_ms,
                "error": format!("HTTP {}: Failed to verify Google OAuth token (expired or invalid)", res.status()),
            }),
            Err(error) => json!({
                "success": false,
                "latencyMs": latency_ms,
                "error": if error.is_timeout() { "Connection to Google OAuth timed out".to_string() } else { error.to_string() },
            }),
        };
    }

    if provider == "openai" {
        let url = format!("{effective_base}/models");
        let response = http
            .get(&url)
            .header("Authorization", format!("Bearer {key}"))
            .timeout(Duration::from_secs(10))
            .send()
            .await;

        let latency_ms = elapsed_ms(started);
        return match response {
            Ok(res) if res.status().is_success() => json!({
                "success": true,
                "latencyMs": latency_ms,
                "message": "Connection successful",
            }),
            Ok(res) => {
                let status = res.status();
                let text = res.text().await.unwrap_or_default();
                json!({
                    "success": false,
                    "latencyMs": latency_ms,
                    "error": format!("HTTP {status}: {}", truncate_chars(&text, 200)),
                })
            }
            Err(error) => json!({
                "success": false,
                "latencyMs": latency_ms,
                "error": if error.is_timeout() { "Connection timeout or failed".to_string() } else { error.to_string() },
            }),
        };
    }

    // Anthropic
    let url = format!("{effective_base}/v1/messages");
    let response = http
        .post(&url)
        .header("Content-Type", "application/json")
        .header("x-api-key", key)
        .header("anthropic-version", "2023-06-01")
        .json(&json!({
            "model": "claude-3-haiku-20240307",
            "max_tokens": 1,
            "messages": [{ "role": "user", "content": "hi" }],
        }))
        .timeout(Duration::from_secs(10))
        .send()
        .await;

    let latency_ms = elapsed_ms(started);
    match response {
        Ok(res) if res.status().is_success() || res.status().as_u16() == 400 => json!({
            "success": true,
            "latencyMs": latency_ms,
            "message": "Connection successful",
        }),
        Ok(res) => {
            let status = res.status();
            let text = res.text().await.unwrap_or_default();
            json!({
                "success": false,
                "latencyMs": latency_ms,
                "error": format!("HTTP {status}: {}", truncate_chars(&text, 200)),
            })
        }
        Err(error) => json!({
            "success": false,
            "latencyMs": latency_ms,
            "error": if error.is_timeout() { "Connection timeout or failed".to_string() } else { error.to_string() },
        }),
    }
}

pub fn new_key_id(now: i64, index: usize) -> String {
    use rand::Rng;
    let suffix: u32 = rand::rng().random_range(0..1000);
    format!("key_{now}_{index}_{suffix}")
}

pub fn generate_random_alias() -> String {
    const ADJECTIVES: [&str; 15] = [
        "hyper", "quantum", "stellar", "apex", "swift", "cyber", "turbo", "neon", "vivid", "sonic",
        "ultra", "prime", "shadow", "cosmic", "emerald",
    ];
    const NOUNS: [&str; 14] = [
        "falcon", "lynx", "neko", "panther", "router", "gateway", "pulse", "engine", "spark",
        "node", "core", "vertex", "nexus", "orbit",
    ];

    use rand::Rng;
    let mut rng = rand::rng();
    let adjective = ADJECTIVES[rng.random_range(0..ADJECTIVES.len())];
    let noun = NOUNS[rng.random_range(0..NOUNS.len())];
    let number = rng.random_range(10..100);
    format!("{adjective}-{noun}-{number}")
}

/// Port of `parseRawKeysInput` from `src/services/upstream-utils.ts`.
pub fn parse_raw_keys_input(
    raw_keys: &str,
    default_prefix: &str,
    start_index: i64,
) -> Vec<(String, String)> {
    if raw_keys.trim().is_empty() {
        return Vec::new();
    }

    let mut results = Vec::new();
    let mut counter = start_index;

    let strip_edges = |value: &str| -> String {
        value
            .trim()
            .trim_matches(|c| matches!(c, ',' | '"' | '\'' | ';'))
            .trim()
            .to_string()
    };

    for line in raw_keys.split('\n') {
        let line = line.trim_end_matches('\r').trim();
        if line.is_empty() {
            continue;
        }

        // Comma separated on a single line, unless it looks like `label: key`.
        if line.contains(',') && !line.contains(':') {
            for part in line
                .split(',')
                .map(str::trim)
                .filter(|part| !part.is_empty())
            {
                let clean = strip_edges(part);
                if !clean.is_empty() {
                    results.push((format!("{default_prefix} #{counter}"), clean));
                    counter += 1;
                }
            }
            continue;
        }

        // `label: key` or `label = key`.
        if let Some(index) = line.find(|c| c == ':' || c == '=') {
            let label = line[..index].trim();
            let rest = line[index + 1..].trim();
            if !label.is_empty() && !rest.is_empty() {
                let raw_key = strip_edges(rest);
                if !raw_key.is_empty() {
                    results.push((label.to_string(), raw_key));
                    continue;
                }
            }
        }

        let clean = strip_edges(line);
        if !clean.is_empty() {
            results.push((format!("{default_prefix} #{counter}"), clean));
            counter += 1;
        }
    }

    results
}

// ---------------------------------------------------------------------------
// Shared upstream CRUD/service layer.
//
// Both the HTTP routes (`/api/upstreams`) and the MCP tools call these
// functions so validation, defaults and mutations live in one place. The
// routes keep their original JSON envelopes by formatting the returned
// domain values exactly as before.
// ---------------------------------------------------------------------------

pub const UNAUTHORIZED_UPSTREAM: &str = "Unauthorized access to upstream keys";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyEntryInput {
    pub id: Option<String>,
    pub name: Option<String>,
    pub key: Option<String>,
    pub is_active: Option<bool>,
    pub created_at: Option<i64>,
    pub refresh_token: Option<String>,
    pub expires_at: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateUpstreamInput {
    pub provider: String,
    pub name: String,
    pub prefix: Option<Value>,
    pub api_key: Option<String>,
    pub api_keys: Option<Vec<String>>,
    pub raw_keys: Option<String>,
    pub key_entries: Option<Vec<KeyEntryInput>>,
    pub base_url: Option<String>,
    pub weight: Option<f64>,
    pub round_robin: Option<bool>,
    pub follow_upstream: Option<bool>,
    pub models: Option<Vec<Value>>,
    pub id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchUpstreamInput {
    pub provider: Option<String>,
    pub name: Option<String>,
    pub prefix: Option<Value>,
    pub api_key: Option<String>,
    pub api_keys: Option<Vec<String>>,
    pub raw_keys: Option<String>,
    pub key_entries: Option<Vec<KeyEntryInput>>,
    pub base_url: Option<Value>,
    pub is_active: Option<bool>,
    pub round_robin: Option<bool>,
    pub weight: Option<f64>,
    pub follow_upstream: Option<bool>,
    pub models: Option<Vec<Value>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddKeysInput {
    pub key: Option<String>,
    pub name: Option<String>,
    pub is_active: Option<bool>,
    pub keys: Option<Vec<String>>,
    pub raw_keys: Option<String>,
    pub key_entries: Option<Vec<KeyEntryInput>>,
}

/// A row split into its key pool, active indexes and models.
pub struct ParsedUpstream {
    pub is_follow: bool,
    pub entries: Vec<UpstreamKeyEntry>,
    pub active_indexes: Vec<usize>,
    pub models: Vec<Value>,
    pub first_key: String,
}

pub fn parse_upstream(item: &UpstreamKey) -> ParsedUpstream {
    let is_follow = item.follow_upstream != 0;
    let entries = if is_follow {
        Vec::new()
    } else {
        parse_upstream_key_entries(item.api_keys.as_deref(), &item.api_key)
    };
    let active_indexes: Vec<usize> = entries
        .iter()
        .enumerate()
        .filter(|(_, entry)| entry.is_active)
        .map(|(index, _)| index)
        .collect();
    let models = parse_upstream_models(item.models.as_deref());
    let first_key = active_indexes
        .first()
        .and_then(|index| entries.get(*index))
        .map(|entry| entry.key.clone())
        .or_else(|| entries.first().map(|entry| entry.key.clone()))
        .unwrap_or_else(|| item.api_key.clone());

    ParsedUpstream {
        is_follow,
        entries,
        active_indexes,
        models,
        first_key,
    }
}

pub fn nullable_string(value: &Option<Value>, trim: bool) -> Option<String> {
    match value {
        Some(Value::String(text)) => {
            let text = if trim { text.trim() } else { text.as_str() };
            if text.is_empty() {
                None
            } else {
                Some(text.to_string())
            }
        }
        _ => None,
    }
}

pub fn entries_from_strings(values: &[String], now: i64) -> Vec<UpstreamKeyEntry> {
    values
        .iter()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .enumerate()
        .map(|(index, key)| UpstreamKeyEntry {
            id: format!("key_{now}_{index}"),
            name: format!("API Key #{}", index + 1),
            key,
            is_active: true,
            created_at: Some(now),
            refresh_token: None,
            expires_at: None,
        })
        .collect()
}

pub fn masked(entries: &[UpstreamKeyEntry]) -> Vec<MaskedKeyEntry> {
    entries.iter().map(MaskedKeyEntry::from).collect()
}

pub fn active_count(entries: &[UpstreamKeyEntry]) -> usize {
    entries.iter().filter(|entry| entry.is_active).count()
}

pub fn first_active_key(entries: &[UpstreamKeyEntry]) -> String {
    entries
        .iter()
        .find(|entry| entry.is_active)
        .or_else(|| entries.first())
        .map(|entry| entry.key.clone())
        .unwrap_or_default()
}

pub async fn get_upstream(db: &Databases, id: &str) -> Result<Option<UpstreamKey>, AppError> {
    Ok(upstream_repo::find_upstream(&db.read, id).await?)
}

pub struct CreatedUpstream {
    pub row: UpstreamKey,
    pub entries: Vec<UpstreamKeyEntry>,
    pub is_follow: bool,
    pub api_key: String,
}

pub enum CreateUpstreamOutcome {
    Success(Box<CreatedUpstream>),
    MissingKey,
}

pub async fn create_upstream(
    db: &Databases,
    input: CreateUpstreamInput,
) -> Result<CreateUpstreamOutcome, AppError> {
    let now = now_ms();

    let is_follow = input.follow_upstream.unwrap_or(false);
    let mut normalized: Vec<UpstreamKeyEntry> = Vec::new();

    let key_entries = input.key_entries.as_deref().unwrap_or(&[]);
    if !key_entries.is_empty() {
        for (index, entry) in key_entries.iter().enumerate() {
            let Some(key) = entry
                .key
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
            else {
                continue;
            };
            normalized.push(UpstreamKeyEntry {
                id: entry
                    .id
                    .clone()
                    .unwrap_or_else(|| format!("key_{now}_{index}")),
                name: entry
                    .name
                    .as_deref()
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| format!("API Key #{}", index + 1)),
                key: key.to_string(),
                is_active: entry.is_active != Some(false),
                created_at: Some(now),
                refresh_token: entry.refresh_token.clone(),
                expires_at: entry.expires_at,
            });
        }
    } else if let Some(raw) = input
        .raw_keys
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        normalized = parse_raw_keys_input(raw, "API Key", 1)
            .into_iter()
            .enumerate()
            .map(|(index, (name, key))| UpstreamKeyEntry {
                id: format!("key_{now}_{index}"),
                name,
                key,
                is_active: true,
                created_at: Some(now),
                refresh_token: None,
                expires_at: None,
            })
            .collect();
    } else if let Some(api_keys) = input.api_keys.as_deref().filter(|list| !list.is_empty()) {
        normalized = entries_from_strings(api_keys, now);
    } else if let Some(api_key) = input
        .api_key
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        let values: Vec<String> = api_key
            .split(['\n', ','])
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .collect();
        normalized = entries_from_strings(&values, now);
    }

    if normalized.is_empty() && !is_follow {
        return Ok(CreateUpstreamOutcome::MissingKey);
    }

    let id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("up_{}", uuid::Uuid::new_v4().simple()));

    let name = {
        let trimmed = input.name.trim();
        if trimmed.is_empty() {
            generate_random_alias()
        } else {
            trimmed.to_string()
        }
    };

    let initial_models = input.models.clone().unwrap_or_default();
    let first_active = normalized.iter().find(|entry| entry.is_active);
    let api_key = if is_follow {
        String::new()
    } else {
        first_active
            .map(|entry| entry.key.clone())
            .or_else(|| normalized.first().map(|entry| entry.key.clone()))
            .unwrap_or_default()
    };

    let row = UpstreamKey {
        id,
        provider: input.provider.clone(),
        name,
        prefix: nullable_string(&input.prefix, true),
        api_key: api_key.clone(),
        api_keys: Some(serde_json::to_string(&normalized).unwrap_or_else(|_| "[]".to_string())),
        models: Some(serde_json::to_string(&initial_models).unwrap_or_else(|_| "[]".to_string())),
        base_url: input
            .base_url
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string),
        is_active: 1,
        round_robin: if is_follow {
            0
        } else if input.round_robin != Some(false) {
            1
        } else {
            0
        },
        weight: input.weight.map(|value| value as i64).unwrap_or(1),
        follow_upstream: if is_follow { 1 } else { 0 },
        created_at: now,
        updated_at: now,
    };
    upstream_repo::insert_upstream(&db.write, &row).await?;

    Ok(CreateUpstreamOutcome::Success(Box::new(CreatedUpstream {
        row,
        entries: normalized,
        is_follow,
        api_key,
    })))
}

pub enum PatchUpstreamOutcome {
    Success(Box<UpstreamKey>),
    NotFound,
}

pub async fn patch_upstream(
    db: &Databases,
    id: &str,
    input: PatchUpstreamInput,
) -> Result<PatchUpstreamOutcome, AppError> {
    let Some(mut row) = upstream_repo::find_upstream(&db.read, id).await? else {
        return Ok(PatchUpstreamOutcome::NotFound);
    };

    let now = now_ms();
    row.updated_at = now;

    if let Some(name) = &input.name {
        row.name = name.trim().to_string();
    }
    if let Some(prefix) = &input.prefix {
        row.prefix = nullable_string(&Some(prefix.clone()), true);
    }
    if let Some(provider) = &input.provider {
        row.provider = provider.clone();
    }
    if let Some(base_url) = &input.base_url {
        row.base_url = nullable_string(&Some(base_url.clone()), true);
    }
    if let Some(is_active) = input.is_active {
        row.is_active = if is_active { 1 } else { 0 };
    }
    if let Some(round_robin) = input.round_robin {
        row.round_robin = if round_robin { 1 } else { 0 };
    }
    if let Some(weight) = input.weight {
        row.weight = weight.max(1.0) as i64;
    }
    if let Some(follow) = input.follow_upstream {
        row.follow_upstream = if follow { 1 } else { 0 };
    }

    if let Some(key_entries) = &input.key_entries {
        let parsed = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
        let existing: HashMap<String, UpstreamKeyEntry> = parsed
            .into_iter()
            .map(|entry| (entry.id.clone(), entry))
            .collect();

        let mut normalized = Vec::new();
        for (index, item) in key_entries.iter().enumerate() {
            let current = item.id.as_ref().and_then(|id| existing.get(id));
            let actual_key = item
                .key
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
                .or_else(|| current.map(|entry| entry.key.clone()));
            let Some(actual_key) = actual_key else {
                continue;
            };

            normalized.push(UpstreamKeyEntry {
                id: item
                    .id
                    .clone()
                    .unwrap_or_else(|| format!("key_{now}_{index}")),
                name: item
                    .name
                    .as_deref()
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .map(str::to_string)
                    .or_else(|| current.map(|entry| entry.name.clone()))
                    .unwrap_or_else(|| format!("API Key #{}", index + 1)),
                key: actual_key,
                is_active: item
                    .is_active
                    .unwrap_or_else(|| current.map(|entry| entry.is_active).unwrap_or(true)),
                created_at: item
                    .created_at
                    .or_else(|| current.and_then(|entry| entry.created_at))
                    .or(Some(now)),
                refresh_token: item
                    .refresh_token
                    .clone()
                    .or_else(|| current.and_then(|entry| entry.refresh_token.clone())),
                expires_at: item
                    .expires_at
                    .or_else(|| current.and_then(|entry| entry.expires_at)),
            });
        }

        if !normalized.is_empty() {
            row.api_keys =
                Some(serde_json::to_string(&normalized).unwrap_or_else(|_| "[]".to_string()));
            row.api_key = normalized
                .iter()
                .find(|entry| entry.is_active)
                .or_else(|| normalized.first())
                .map(|entry| entry.key.clone())
                .unwrap_or_default();
        }
    } else if let Some(raw) = input
        .raw_keys
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        let parsed = parse_raw_keys_input(raw, "API Key", 1);
        if !parsed.is_empty() {
            let normalized: Vec<UpstreamKeyEntry> = parsed
                .into_iter()
                .enumerate()
                .map(|(index, (name, key))| UpstreamKeyEntry {
                    id: format!("key_{now}_{index}"),
                    name,
                    key,
                    is_active: true,
                    created_at: Some(now),
                    refresh_token: None,
                    expires_at: None,
                })
                .collect();
            row.api_keys =
                Some(serde_json::to_string(&normalized).unwrap_or_else(|_| "[]".to_string()));
            row.api_key = normalized
                .first()
                .map(|entry| entry.key.clone())
                .unwrap_or_default();
        }
    } else if let Some(api_keys) = &input.api_keys {
        let normalized = entries_from_strings(api_keys, now);
        if !normalized.is_empty() {
            row.api_keys =
                Some(serde_json::to_string(&normalized).unwrap_or_else(|_| "[]".to_string()));
            row.api_key = normalized
                .first()
                .map(|entry| entry.key.clone())
                .unwrap_or_default();
        }
    } else if let Some(api_key) = input
        .api_key
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        let values: Vec<String> = api_key
            .split(['\n', ','])
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .collect();
        let normalized = entries_from_strings(&values, now);
        if !normalized.is_empty() {
            row.api_keys =
                Some(serde_json::to_string(&normalized).unwrap_or_else(|_| "[]".to_string()));
            row.api_key = normalized
                .first()
                .map(|entry| entry.key.clone())
                .unwrap_or_default();
        }
    }

    if let Some(models) = &input.models {
        row.models = Some(serde_json::to_string(models).unwrap_or_else(|_| "[]".to_string()));
    }

    upstream_repo::update_upstream_row(&db.write, &row).await?;
    Ok(PatchUpstreamOutcome::Success(Box::new(row)))
}

/// Returns `false` when the upstream does not exist.
pub async fn delete_upstream_by_id(db: &Databases, id: &str) -> Result<bool, AppError> {
    if upstream_repo::find_upstream(&db.read, id).await?.is_none() {
        return Ok(false);
    }
    upstream_repo::delete_upstream(&db.write, id).await?;
    Ok(true)
}

pub enum AddKeysOutcome {
    /// The exact `/api/upstreams/{id}/keys` response body.
    Success(Value),
    NotFound,
    FollowUpstream,
    NoValidKeys,
}

pub async fn add_upstream_keys(
    db: &Databases,
    id: &str,
    input: AddKeysInput,
) -> Result<AddKeysOutcome, AppError> {
    let Some(mut row) = upstream_repo::find_upstream(&db.read, id).await? else {
        return Ok(AddKeysOutcome::NotFound);
    };
    if row.follow_upstream != 0 {
        return Ok(AddKeysOutcome::FollowUpstream);
    }

    let existing = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
    let mut new_entries: Vec<UpstreamKeyEntry> = Vec::new();
    let now = now_ms();
    let default_active = input.is_active != Some(false);

    if let Some(key) = input
        .key
        .as_deref()
        .map(str::trim)
        .filter(|key| !key.is_empty())
    {
        new_entries.push(UpstreamKeyEntry {
            id: new_key_id(now, 0),
            name: input
                .name
                .as_deref()
                .map(str::trim)
                .filter(|name| !name.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("API Key #{}", existing.len() + 1)),
            key: key.to_string(),
            is_active: default_active,
            created_at: Some(now),
            refresh_token: None,
            expires_at: None,
        });
    }

    if let Some(keys) = &input.keys {
        for (index, key) in keys
            .iter()
            .map(|key| key.trim())
            .filter(|key| !key.is_empty())
            .enumerate()
        {
            new_entries.push(UpstreamKeyEntry {
                id: new_key_id(now, index),
                name: input
                    .name
                    .as_deref()
                    .map(|name| format!("{} #{}", name.trim(), index + 1))
                    .unwrap_or_else(|| {
                        format!("API Key #{}", existing.len() + new_entries.len() + 1)
                    }),
                key: key.to_string(),
                is_active: default_active,
                created_at: Some(now),
                refresh_token: None,
                expires_at: None,
            });
        }
    }

    if let Some(raw) = input
        .raw_keys
        .as_deref()
        .filter(|raw| !raw.trim().is_empty())
    {
        let prefix = input
            .name
            .as_deref()
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .unwrap_or("API Key");
        for (index, (_name, key)) in parse_raw_keys_input(raw, prefix, existing.len() as i64 + 1)
            .into_iter()
            .enumerate()
        {
            new_entries.push(UpstreamKeyEntry {
                id: new_key_id(now, index),
                name: _name,
                key,
                is_active: default_active,
                created_at: Some(now),
                refresh_token: None,
                expires_at: None,
            });
        }
    }

    if let Some(entries) = &input.key_entries {
        for (index, entry) in entries.iter().enumerate() {
            let Some(key) = entry
                .key
                .as_deref()
                .map(str::trim)
                .filter(|key| !key.is_empty())
            else {
                continue;
            };
            new_entries.push(UpstreamKeyEntry {
                id: entry.id.clone().unwrap_or_else(|| new_key_id(now, index)),
                name: entry
                    .name
                    .as_deref()
                    .map(str::trim)
                    .filter(|name| !name.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| {
                        format!("API Key #{}", existing.len() + new_entries.len() + 1)
                    }),
                key: key.to_string(),
                is_active: entry.is_active != Some(false),
                created_at: Some(now),
                refresh_token: None,
                expires_at: None,
            });
        }
    }

    if new_entries.is_empty() {
        return Ok(AddKeysOutcome::NoValidKeys);
    }

    let mut merged = existing;
    merged.extend(new_entries.iter().cloned());

    row.api_key = first_active_key(&merged);
    row.api_keys = Some(serde_json::to_string(&merged).unwrap_or_else(|_| "[]".to_string()));
    row.updated_at = now;
    upstream_repo::update_upstream_row(&db.write, &row).await?;

    Ok(AddKeysOutcome::Success(json!({
        "success": true,
        "addedCount": new_entries.len(),
        "totalKeysCount": merged.len(),
        "activeKeysCount": active_count(&merged),
        "keyEntries": masked(&merged),
    })))
}

pub enum DeleteKeyOutcome {
    /// The exact `/api/upstreams/{id}/keys/{key_id}` response body.
    Success(Value),
    NotFound,
    KeyNotFound,
}

pub async fn delete_upstream_key(
    db: &Databases,
    id: &str,
    key_id: &str,
) -> Result<DeleteKeyOutcome, AppError> {
    let Some(mut row) = upstream_repo::find_upstream(&db.read, id).await? else {
        return Ok(DeleteKeyOutcome::NotFound);
    };

    let entries = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
    if !entries.iter().any(|entry| entry.id == key_id) {
        return Ok(DeleteKeyOutcome::KeyNotFound);
    }

    let remaining: Vec<UpstreamKeyEntry> = entries
        .into_iter()
        .filter(|entry| entry.id != key_id)
        .collect();

    row.api_key = first_active_key(&remaining);
    row.api_keys = Some(serde_json::to_string(&remaining).unwrap_or_else(|_| "[]".to_string()));
    row.updated_at = now_ms();
    upstream_repo::update_upstream_row(&db.write, &row).await?;

    Ok(DeleteKeyOutcome::Success(json!({
        "success": true,
        "message": "Key deleted successfully",
        "totalKeysCount": remaining.len(),
        "activeKeysCount": active_count(&remaining),
        "keyEntries": masked(&remaining),
    })))
}

pub enum FetchModelsOutcome {
    NotFound,
    NoKey,
    Failed(String),
    Success(Vec<Value>),
}

pub async fn fetch_upstream_models(
    db: &Databases,
    http: &reqwest::Client,
    id: &str,
) -> Result<FetchModelsOutcome, AppError> {
    use std::time::Duration;

    let Some(mut row) = upstream_repo::find_upstream(&db.read, id).await? else {
        return Ok(FetchModelsOutcome::NotFound);
    };

    let is_follow = row.follow_upstream != 0;
    let entries = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
    let key = entries
        .iter()
        .find(|entry| entry.is_active)
        .or_else(|| entries.first())
        .map(|entry| entry.key.clone())
        .unwrap_or_else(|| row.api_key.clone());

    if key.is_empty() && !is_follow {
        return Ok(FetchModelsOutcome::NoKey);
    }

    let current_models = parse_upstream_models(row.models.as_deref());
    let existing_enabled: HashMap<String, bool> = current_models
        .iter()
        .filter_map(|model| {
            model
                .get("id")
                .and_then(Value::as_str)
                .map(|id| (id.to_string(), model_enabled(model)))
        })
        .collect();

    let mut fetched_ids: Vec<String> = Vec::new();
    let mut upstream_enabled: HashMap<String, bool> = HashMap::new();

    if is_follow {
        let base = base_url(&row);
        let url = if base.ends_with("/v1") {
            format!("{base}/models")
        } else {
            format!("{base}/v1/models")
        };

        let mut request = http.get(&url);
        if key.is_empty() {
            request = request.header("Accept", "application/json");
        } else {
            request = request.header("Authorization", format!("Bearer {key}"));
        }

        if let Ok(response) = request.timeout(Duration::from_secs(15)).send().await {
            if response.status().is_success() {
                if let Ok(data) = response.json::<Value>().await {
                    if let Some(items) = data.get("data").and_then(Value::as_array) {
                        for model in items {
                            if let Some(id) = model.get("id").and_then(Value::as_str) {
                                fetched_ids.push(id.to_string());
                                if let Some(enabled) = model.get("enabled") {
                                    upstream_enabled.insert(id.to_string(), js_truthy(enabled));
                                }
                            }
                        }
                    }
                }
            }
        }

        if fetched_ids.is_empty() {
            if let Ok(live) = fetch_bandelbanget_models(http).await {
                for model in live {
                    if let Some(id) = model.get("id").and_then(Value::as_str) {
                        fetched_ids.push(id.to_string());
                        upstream_enabled.insert(
                            id.to_string(),
                            model.get("enabled").map(js_truthy).unwrap_or(false),
                        );
                    }
                }
            }
        }
    } else if row.provider == "openai" {
        let base = base_url(&row);
        let lower_name = row.name.to_lowercase();

        if base.contains("githubcopilot.com")
            || key.starts_with("ghu_")
            || key.starts_with("gho_")
            || lower_name.contains("copilot")
        {
            fetched_ids = match fetch_copilot_live_models(http, &key).await {
                Ok(models) => models.into_iter().map(|(id, _)| id).collect(),
                Err(_) => COPILOT_DEFAULT_MODELS
                    .iter()
                    .map(|id| id.to_string())
                    .collect(),
            };
        } else if base.contains("cloudcode-pa.googleapis.com")
            || key.starts_with("ya29.")
            || lower_name.contains("antigravity")
        {
            fetched_ids = fetch_antigravity_live_models(http, &key)
                .await
                .into_iter()
                .map(|(id, _)| id)
                .collect();
        } else if base.contains("chatgpt.com/backend-api/codex") || lower_name.contains("codex") {
            fetched_ids = CODEX_DEFAULT_MODELS
                .iter()
                .map(|id| id.to_string())
                .collect();
        } else if base.contains("bandelbanget.xyz") || lower_name.contains("bandelbanget") {
            if let Ok(live) = fetch_bandelbanget_models(http).await {
                fetched_ids = live
                    .iter()
                    .filter_map(|model| model.get("id").and_then(Value::as_str))
                    .map(str::to_string)
                    .collect();
            }
        } else {
            let url = format!("{base}/models");
            match http
                .get(&url)
                .header("Authorization", format!("Bearer {key}"))
                .timeout(Duration::from_secs(12))
                .send()
                .await
            {
                Ok(response) if response.status().is_success() => {
                    if let Ok(data) = response.json::<Value>().await {
                        if let Some(items) = data.get("data").and_then(Value::as_array) {
                            fetched_ids = items
                                .iter()
                                .filter_map(|model| model.get("id").and_then(Value::as_str))
                                .map(str::to_string)
                                .collect();
                        }
                    }
                }
                Ok(response) => {
                    let status = response.status();
                    let text = response.text().await.unwrap_or_default();
                    return Ok(FetchModelsOutcome::Failed(format!(
                        "Upstream error HTTP {status}: {}",
                        truncate_chars(&text, 150)
                    )));
                }
                Err(error) => return Ok(FetchModelsOutcome::Failed(error.to_string())),
            }
        }
    } else {
        // Anthropic
        let base = base_url(&row);
        let url = format!("{base}/v1/models");
        if let Ok(response) = http
            .get(&url)
            .header("x-api-key", &key)
            .header("anthropic-version", "2023-06-01")
            .timeout(Duration::from_secs(8))
            .send()
            .await
        {
            if response.status().is_success() {
                if let Ok(data) = response.json::<Value>().await {
                    if let Some(items) = data.get("data").and_then(Value::as_array) {
                        fetched_ids = items
                            .iter()
                            .filter_map(|model| model.get("id").and_then(Value::as_str))
                            .map(str::to_string)
                            .collect();
                    }
                }
            }
        }
        if fetched_ids.is_empty() {
            fetched_ids = CLAUDE_DEFAULT_MODELS
                .iter()
                .map(|id| id.to_string())
                .collect();
        }
    }

    fetched_ids.sort();
    fetched_ids.dedup();

    if fetched_ids.is_empty() {
        return Ok(FetchModelsOutcome::Failed(
            "No models returned by upstream provider".to_string(),
        ));
    }

    // Any existing configured model keeps its enabled value; new models
    // default to disabled (or to the upstream flag for pass-through).
    let new_models: Vec<Value> = fetched_ids
        .iter()
        .map(|id| {
            json!({
                "id": id,
                "enabled": if is_follow {
                    upstream_enabled.get(id).copied().unwrap_or(true)
                } else {
                    existing_enabled.get(id).copied().unwrap_or(false)
                },
            })
        })
        .collect();

    row.models = Some(serde_json::to_string(&new_models).unwrap_or_else(|_| "[]".to_string()));
    row.updated_at = now_ms();
    upstream_repo::update_upstream_row(&db.write, &row).await?;

    Ok(FetchModelsOutcome::Success(new_models))
}

pub struct TestUpstreamSuccess {
    pub result: Value,
    pub key_id: Option<String>,
    pub key_name: Option<String>,
}

pub enum TestUpstreamOutcome {
    NotFound,
    KeyNotFound,
    NoKey,
    Success(TestUpstreamSuccess),
}

pub async fn test_upstream(
    db: &Databases,
    http: &reqwest::Client,
    id: &str,
    key_id: Option<&str>,
) -> Result<TestUpstreamOutcome, AppError> {
    let Some(row) = upstream_repo::find_upstream(&db.read, id).await? else {
        return Ok(TestUpstreamOutcome::NotFound);
    };

    let entries = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);

    let (key, key_name) = if let Some(key_id) = key_id {
        let Some(target) = entries.iter().find(|entry| entry.id == key_id) else {
            return Ok(TestUpstreamOutcome::KeyNotFound);
        };
        (target.key.clone(), Some(target.name.clone()))
    } else {
        (
            entries
                .iter()
                .find(|entry| entry.is_active)
                .or_else(|| entries.first())
                .map(|entry| entry.key.clone())
                .unwrap_or_else(|| row.api_key.clone()),
            None,
        )
    };

    // The HTTP key-specific route tests the selected entry even when its key
    // is empty; only the active-key route rejects an empty key.
    if key_id.is_none() && key.is_empty() {
        return Ok(TestUpstreamOutcome::NoKey);
    }

    let result = test_single_key(http, &row.provider, row.base_url.as_deref(), &key).await;
    Ok(TestUpstreamOutcome::Success(TestUpstreamSuccess {
        result,
        key_id: key_id.map(str::to_string),
        key_name,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mask_matches_typescript_rules() {
        assert_eq!(mask_key(""), "******");
        assert_eq!(mask_key("short"), "******");
        assert_eq!(mask_key("sk-1234567890abcdef"), "sk-123...cdef");
    }

    #[test]
    fn parses_string_and_object_entries() {
        let raw = r#"["sk-aaaaaaaaaaaa", {"id":"k2","name":"Second","key":"sk-bbbbbbbbbbbb","isActive":false}]"#;
        let entries = parse_upstream_key_entries(Some(raw), "");
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].id, "key_1_aaaa");
        assert_eq!(entries[1].name, "Second");
        assert!(!entries[1].is_active);
    }

    #[test]
    fn empty_array_does_not_fall_back() {
        let entries = parse_upstream_key_entries(Some("[]"), "sk-fallback");
        assert!(entries.is_empty());
    }

    #[test]
    fn falls_back_to_primary_key() {
        let entries = parse_upstream_key_entries(None, "sk-primary-key-value");
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].id, "key_primary");
    }

    #[test]
    fn placeholder_keys_are_ignored() {
        assert!(parse_upstream_key_entries(None, "bb-default").is_empty());
        assert!(parse_upstream_key_entries(None, "sk-bb-placeholder").is_empty());
    }

    #[test]
    fn models_parse_only_arrays() {
        assert_eq!(
            parse_upstream_models(Some(r#"[{"id":"m","enabled":true}]"#)).len(),
            1
        );
        assert!(parse_upstream_models(Some(r#"{"id":"m"}"#)).is_empty());
        assert!(parse_upstream_models(Some("not json")).is_empty());
        assert!(parse_upstream_models(None).is_empty());
    }
}
