//! Global optimization settings stored as `opt_*` rows in `settings`.
//! Ported from `src/services/optimizer.ts`.

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use crate::db::repo::settings as settings_repo;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OptimizationSettings {
    pub cache_enabled: bool,
    pub rtk_compression: bool,
    pub caveman_mode: bool,
    pub minify_prompt: bool,
    pub cache_ttl_seconds: i64,
    pub https_only: bool,
    pub request_timeout_seconds: i64,
    pub model_prefix_enabled: bool,
    pub default_context_window: i64,
}

impl Default for OptimizationSettings {
    fn default() -> Self {
        Self {
            cache_enabled: true,
            rtk_compression: false,
            caveman_mode: false,
            minify_prompt: false,
            cache_ttl_seconds: 3600,
            https_only: false,
            request_timeout_seconds: 0,
            model_prefix_enabled: true,
            default_context_window: crate::services::model_limits::DEFAULT_CONTEXT_WINDOW,
        }
    }
}

fn parse_i64(value: Option<&String>, fallback: i64) -> i64 {
    value
        .and_then(|raw| raw.trim().parse::<i64>().ok())
        .unwrap_or(fallback)
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OptimizationPatch {
    pub cache_enabled: Option<bool>,
    pub rtk_compression: Option<bool>,
    pub caveman_mode: Option<bool>,
    pub minify_prompt: Option<bool>,
    pub cache_ttl_seconds: Option<f64>,
    pub https_only: Option<bool>,
    pub request_timeout_seconds: Option<f64>,
    pub model_prefix_enabled: Option<bool>,
    pub default_context_window: Option<f64>,
}

pub async fn update_settings(
    pool: &SqlitePool,
    patch: OptimizationPatch,
) -> Result<OptimizationSettings, crate::error::AppError> {
    let mut writes: Vec<(&str, String)> = Vec::new();

    if let Some(value) = patch.cache_enabled {
        writes.push(("opt_cache_enabled", if value { "1" } else { "0" }.into()));
    }
    if let Some(value) = patch.rtk_compression {
        writes.push(("opt_rtk_compression", if value { "1" } else { "0" }.into()));
    }
    if let Some(value) = patch.caveman_mode {
        writes.push(("opt_caveman_mode", if value { "1" } else { "0" }.into()));
    }
    if let Some(value) = patch.minify_prompt {
        writes.push(("opt_minify_prompt", if value { "1" } else { "0" }.into()));
    }
    if let Some(value) = patch.cache_ttl_seconds {
        writes.push((
            "opt_cache_ttl",
            format!("{}", value.max(60.0).floor() as i64),
        ));
    }
    if let Some(value) = patch.https_only {
        writes.push(("opt_https_only", if value { "1" } else { "0" }.into()));
    }
    if let Some(value) = patch.request_timeout_seconds {
        let timeout = value.max(0.0).floor() as i64;
        writes.push(("opt_request_timeout", timeout.to_string()));
    }
    if let Some(value) = patch.model_prefix_enabled {
        writes.push((
            "opt_model_prefix_enabled",
            if value { "1" } else { "0" }.into(),
        ));
    }
    if let Some(value) = patch.default_context_window {
        let window =
            crate::services::model_limits::sanitize_context_window(value.max(0.0).floor() as i64)
                .unwrap_or(crate::services::model_limits::DEFAULT_CONTEXT_WINDOW);
        writes.push(("opt_default_context_window", window.to_string()));
    }

    for (key, value) in writes {
        settings_repo::upsert(pool, key, &value).await?;
    }

    Ok(get_settings(pool).await)
}

/// RTK compression: collapse whitespace, drop repeated consecutive lines.
pub fn apply_rtk_compression(text: &str) -> String {
    if text.chars().count() < 10 {
        return text.to_string();
    }

    let mut cleaned = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            ' ' | '\t' => {
                cleaned.push(' ');
                while matches!(chars.peek(), Some(' ') | Some('\t')) {
                    chars.next();
                }
            }
            '\n' => {
                let mut newlines = 1;
                while chars.peek() == Some(&'\n') {
                    chars.next();
                    newlines += 1;
                }
                for _ in 0..newlines.min(2) {
                    cleaned.push('\n');
                }
            }
            other => cleaned.push(other),
        }
    }

    let mut filtered: Vec<&str> = Vec::new();
    for line in cleaned.split('\n') {
        let current = line.trim();
        let previous = filtered.last().map(|line| line.trim()).unwrap_or("");
        if !current.is_empty() && current == previous {
            continue;
        }
        filtered.push(line);
    }
    filtered.join("\n")
}

/// Trim line ends and collapse consecutive blank lines.
pub fn minify_content(text: &str) -> String {
    if text.is_empty() {
        return text.to_string();
    }

    let lines: Vec<&str> = text.split('\n').collect();
    let mut out: Vec<&str> = Vec::new();
    for (index, line) in lines.iter().enumerate() {
        let trimmed_end = line.trim_end();
        let previous_blank = index > 0 && lines[index - 1].trim().is_empty();
        if trimmed_end.trim().is_empty() && previous_blank {
            continue;
        }
        out.push(trimmed_end);
    }
    out.join("\n")
}

pub fn normalize_developer_role(body: serde_json::Value) -> serde_json::Value {
    let mut body = body;
    let Some(messages) = body
        .get_mut("messages")
        .and_then(|value| value.as_array_mut())
    else {
        return body;
    };

    for message in messages.iter_mut() {
        if message.get("role").and_then(|value| value.as_str()) == Some("developer") {
            if let Some(object) = message.as_object_mut() {
                object.insert("role".into(), serde_json::json!("system"));
            }
        }
    }

    body
}

const CAVEMAN_INSTRUCTION: &str = "Caveman Mode Active: Respond with extreme brevity and maximum density. Omit all pleasantries, preambles, greetings, apologies, and conversational fluff. Use telegram style where appropriate.";

pub fn optimize_request_body(
    body: &serde_json::Value,
    provider: &str,
    settings: &OptimizationSettings,
) -> serde_json::Value {
    if !settings.rtk_compression && !settings.caveman_mode && !settings.minify_prompt {
        return body.clone();
    }

    let mut cloned = body.clone();

    if settings.caveman_mode {
        if provider == "openai" {
            if let Some(messages) = cloned
                .get_mut("messages")
                .and_then(|value| value.as_array_mut())
            {
                let existing = messages.iter_mut().find(|message| {
                    message.get("role").and_then(|value| value.as_str()) == Some("system")
                });
                match existing {
                    Some(message) => {
                        let current = message
                            .get("content")
                            .map(crate::util::js_string)
                            .unwrap_or_default();
                        message["content"] = serde_json::json!(format!(
                            "{current}\n\n[DIRECTIVE: {CAVEMAN_INSTRUCTION}]"
                        ));
                    }
                    None => messages.insert(
                        0,
                        serde_json::json!({
                            "role": "system",
                            "content": CAVEMAN_INSTRUCTION,
                        }),
                    ),
                }
            }
        } else if provider == "anthropic" {
            let current = cloned.get("system").cloned();
            match current {
                Some(value) if crate::services::upstreams::js_truthy(&value) => {
                    cloned["system"] = serde_json::json!(format!(
                        "{}\n\n[DIRECTIVE: {CAVEMAN_INSTRUCTION}]",
                        crate::util::js_string(&value)
                    ));
                }
                _ => {
                    cloned["system"] = serde_json::json!(CAVEMAN_INSTRUCTION);
                }
            }
        }
    }

    if settings.rtk_compression || settings.minify_prompt {
        if let Some(messages) = cloned
            .get_mut("messages")
            .and_then(|value| value.as_array_mut())
        {
            for message in messages.iter_mut() {
                let Some(content) = message.get("content").and_then(|value| value.as_str()) else {
                    continue;
                };
                let mut text = content.to_string();
                if settings.minify_prompt {
                    text = minify_content(&text);
                }
                if settings.rtk_compression {
                    text = apply_rtk_compression(&text);
                }
                message["content"] = serde_json::json!(text);
            }
        }
    }

    cloned
}

pub fn is_https_request(req: &actix_web::HttpRequest) -> bool {
    if let Some(proto) = req
        .headers()
        .get("x-forwarded-proto")
        .and_then(|value| value.to_str().ok())
    {
        if proto.trim().eq_ignore_ascii_case("https") {
            return true;
        }
    }
    if let Some(ssl) = req
        .headers()
        .get("x-forwarded-ssl")
        .and_then(|value| value.to_str().ok())
    {
        if ssl.eq_ignore_ascii_case("on") {
            return true;
        }
    }
    req.connection_info().scheme() == "https"
}

/// Global HTTPS-only policy applied to proxy routes. Settings are read from
/// the database on each call, exactly like `checkHttpsRequirement`.
pub async fn check_https_requirement(
    state: &crate::state::AppState,
    req: &actix_web::HttpRequest,
) -> Option<actix_web::HttpResponse> {
    let settings = get_settings(&state.db.read).await;
    if !settings.https_only || is_https_request(req) {
        return None;
    }

    Some(
        actix_web::HttpResponse::Forbidden().json(serde_json::json!({
            "error": {
                "message": "HTTPS is required by server policy. Unencrypted HTTP requests are rejected. Please use https:// or set 'X-Forwarded-Proto: https'.",
                "type": "https_required",
                "code": "https_only",
            }
        })),
    )
}

pub async fn clear_response_cache(pool: &SqlitePool) -> Result<i64, sqlx::Error> {
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM response_cache")
        .fetch_one(pool)
        .await?;
    sqlx::query("DELETE FROM response_cache")
        .execute(pool)
        .await?;
    Ok(count)
}

pub async fn get_settings(pool: &SqlitePool) -> OptimizationSettings {
    let rows: Vec<(String, String)> =
        match sqlx::query_as("SELECT key, value FROM settings WHERE key LIKE 'opt_%'")
            .fetch_all(pool)
            .await
        {
            Ok(rows) => rows,
            Err(_) => return OptimizationSettings::default(),
        };

    let map: std::collections::HashMap<String, String> = rows.into_iter().collect();
    let timeout = parse_i64(map.get("opt_request_timeout"), 0);

    OptimizationSettings {
        cache_enabled: map
            .get("opt_cache_enabled")
            .map(|v| v != "0")
            .unwrap_or(true),
        rtk_compression: map
            .get("opt_rtk_compression")
            .map(|v| v == "1")
            .unwrap_or(false),
        caveman_mode: map
            .get("opt_caveman_mode")
            .map(|v| v == "1")
            .unwrap_or(false),
        minify_prompt: map
            .get("opt_minify_prompt")
            .map(|v| v == "1")
            .unwrap_or(false),
        cache_ttl_seconds: parse_i64(map.get("opt_cache_ttl"), 3600),
        https_only: map.get("opt_https_only").map(|v| v == "1").unwrap_or(false),
        request_timeout_seconds: if timeout < 0 { 0 } else { timeout },
        model_prefix_enabled: map
            .get("opt_model_prefix_enabled")
            .map(|v| v != "0")
            .unwrap_or(true),
        default_context_window: crate::services::model_limits::sanitize_context_window(parse_i64(
            map.get("opt_default_context_window"),
            crate::services::model_limits::DEFAULT_CONTEXT_WINDOW,
        ))
        .unwrap_or(crate::services::model_limits::DEFAULT_CONTEXT_WINDOW),
    }
}
