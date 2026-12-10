//! Upstream provider parsing/serialization helpers, ported from
//! `src/services/router.ts` and `src/services/upstream-utils.ts`.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::db::models::UpstreamKey;
use crate::util::js_string;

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
