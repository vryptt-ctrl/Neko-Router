//! BandelBanget provider helpers, ported from `src/services/bandelbanget.ts`:
//! live model discovery, connectivity test and the two managed upstream rows
//! (follow-upstream pass-through and input-key pool).

use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::providers::repo as upstream_repo;
use crate::features::providers::service::{js_truthy, model_enabled, parse_upstream_models};
use crate::platform::db::models::UpstreamKey;
use crate::platform::util::now_ms;
use crate::state::AppState;

pub const BASE_URL: &str = "https://bandelbanget.xyz/v1";
pub const MODELS_URL: &str = "https://bandelbanget.xyz/v1/models";
pub const CHAT_URL: &str = "https://bandelbanget.xyz/v1/chat/completions";
pub const PROVIDER_ID_FOLLOW: &str = "up_bandelbanget_follow";
pub const PROVIDER_ID_INPUT: &str = "up_bandelbanget_input";
pub const NAME_FOLLOW: &str = "BandelBanget";
pub const NAME_INPUT: &str = "BandelBanget";

fn map_live_model(model: &Value) -> Value {
    let id = model
        .get("id")
        .map(crate::platform::util::js_string)
        .unwrap_or_default();
    let mut item = serde_json::Map::new();
    item.insert("id".into(), json!(id.clone()));
    item.insert("name".into(), json!(id));
    item.insert(
        "object".into(),
        json!(model
            .get("object")
            .map(crate::platform::util::js_string)
            .unwrap_or_else(|| "model".to_string())),
    );
    if let Some(created) = model.get("created") {
        item.insert("created".into(), created.clone());
    }
    if let Some(owned_by) = model.get("owned_by") {
        item.insert("owned_by".into(), owned_by.clone());
    }
    item.insert(
        "enabled".into(),
        json!(model.get("enabled").map(js_truthy).unwrap_or(false)),
    );
    item.insert(
        "vision".into(),
        json!(model.get("vision").map(js_truthy).unwrap_or(false)),
    );
    item.insert(
        "grade".into(),
        json!(model
            .get("grade")
            .and_then(Value::as_str)
            .unwrap_or_default()),
    );
    if let Some(modalities) = model.get("modalities") {
        item.insert("modalities".into(), modalities.clone());
    }
    Value::Object(item)
}

/// Fetch live models from `https://bandelbanget.xyz/v1/models`.
pub async fn fetch_live_models(http: &reqwest::Client) -> Result<Vec<Value>, String> {
    let response = http
        .get(MODELS_URL)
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
    let Some(items) = data.get("data").and_then(Value::as_array) else {
        return Ok(Vec::new());
    };

    Ok(items.iter().map(map_live_model).collect())
}

/// Latency/connectivity probe against the BandelBanget chat endpoint.
pub async fn test_connection(http: &reqwest::Client, key: Option<&str>) -> Value {
    let started = Instant::now();
    let latency = || started.elapsed().as_millis() as i64;

    let key = key.map(str::trim).filter(|value| !value.is_empty());
    let authorization = match key {
        Some(value) if value != "bb-default" => format!("Bearer {value}"),
        _ => "Bearer bb-default".to_string(),
    };

    let response = http
        .post(CHAT_URL)
        .header("Content-Type", "application/json")
        .header("Authorization", authorization)
        .json(&json!({
            "model": "deepseek-v4-flash",
            "messages": [{ "role": "user", "content": "ping" }],
            "max_tokens": 5,
        }))
        .timeout(Duration::from_secs(12))
        .send()
        .await;

    match response {
        Ok(response) if response.status().is_success() => json!({
            "success": true,
            "latencyMs": latency(),
            "message": "BandelBanget upstream is online and responding normally.",
        }),
        Ok(response) => {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            json!({
                "success": false,
                "latencyMs": latency(),
                "error": format!("HTTP {status}: {}", crate::features::providers::service::truncate_chars(&text, 200)),
            })
        }
        Err(error) => json!({
            "success": false,
            "latencyMs": latency(),
            "error": if error.is_timeout() {
                "Connection to BandelBanget timed out".to_string()
            } else {
                error.to_string()
            },
        }),
    }
}

fn serialized_models(models: &[Value]) -> String {
    serde_json::to_string(models).unwrap_or_else(|_| "[]".to_string())
}

async fn refresh_models_if(
    state: &AppState,
    row: &mut UpstreamKey,
    should_refresh: bool,
) -> Result<(), AppError> {
    if !should_refresh {
        return Ok(());
    }
    if let Ok(live) = fetch_live_models(&state.http).await {
        if !live.is_empty() {
            row.models = Some(serialized_models(&live));
            row.updated_at = now_ms();
            upstream_repo::update_upstream_row(&state.db.write, row).await?;
        }
    }
    Ok(())
}

/// Ensures both managed BandelBanget providers exist and returns them.
pub async fn ensure_providers(state: &AppState) -> Result<(UpstreamKey, UpstreamKey), AppError> {
    let now = now_ms();

    // 1. Follow-upstream pass-through provider.
    let mut follow =
        upstream_repo::find_upstream_by_base_url_and_follow(&state.db.read, BASE_URL).await?;
    if follow.is_none() {
        follow = upstream_repo::find_upstream(&state.db.read, PROVIDER_ID_FOLLOW).await?;
    }

    let follow = if let Some(mut follow) = follow {
        follow.name = NAME_FOLLOW.to_string();
        follow.api_key = String::new();
        follow.api_keys = Some("[]".to_string());
        follow.follow_upstream = 1;
        follow.base_url = Some(BASE_URL.to_string());
        upstream_repo::update_upstream_row(&state.db.write, &follow).await?;

        let should_refresh = parse_upstream_models(follow.models.as_deref()).is_empty();
        refresh_models_if(state, &mut follow, should_refresh).await?;
        follow
    } else {
        let initial = fetch_live_models(&state.http).await.unwrap_or_default();
        let row = UpstreamKey {
            id: PROVIDER_ID_FOLLOW.to_string(),
            provider: "openai".to_string(),
            name: NAME_FOLLOW.to_string(),
            prefix: Some("bb".to_string()),
            api_key: String::new(),
            api_keys: Some("[]".to_string()),
            models: Some(serialized_models(&initial)),
            base_url: Some(BASE_URL.to_string()),
            is_active: 1,
            round_robin: 0,
            weight: 1,
            follow_upstream: 1,
            created_at: now,
            updated_at: now,
        };
        upstream_repo::insert_upstream(&state.db.write, &row).await?;
        row
    };

    // 2. Input-key provider.
    let mut input = upstream_repo::find_upstream(&state.db.read, PROVIDER_ID_INPUT).await?;
    if input.is_none() {
        input = upstream_repo::find_upstream_by_name(&state.db.read, NAME_INPUT).await?;
    }

    let input = if let Some(mut input) = input {
        let legacy_entries = format!(
            "[{{\"id\":\"key_bb_upstream_default\",\"name\":\"BB Pass-through\",\"key\":\"bb-default\",\"isActive\":true,\"createdAt\":{now}}}]"
        );
        let is_placeholder = input.api_key == "sk-bb-placeholder"
            || input.api_key == "bb-default"
            || input.api_keys.as_deref() == Some(legacy_entries.as_str());
        if is_placeholder {
            input.name = NAME_INPUT.to_string();
            input.api_key = String::new();
            input.api_keys = Some("[]".to_string());
            input.base_url = Some(BASE_URL.to_string());
            upstream_repo::update_upstream_row(&state.db.write, &input).await?;
        }

        let models = parse_upstream_models(input.models.as_deref());
        refresh_models_if(state, &mut input, models.len() <= 6).await?;
        input
    } else {
        let live = fetch_live_models(&state.http).await.unwrap_or_default();
        let row = UpstreamKey {
            id: PROVIDER_ID_INPUT.to_string(),
            provider: "openai".to_string(),
            name: NAME_INPUT.to_string(),
            prefix: Some("bb".to_string()),
            api_key: String::new(),
            api_keys: Some("[]".to_string()),
            models: Some(serialized_models(&live)),
            base_url: Some(BASE_URL.to_string()),
            is_active: 1,
            round_robin: 1,
            weight: 1,
            follow_upstream: 0,
            created_at: now,
            updated_at: now,
        };
        upstream_repo::insert_upstream(&state.db.write, &row).await?;
        row
    };

    Ok((follow, input))
}

/// Replaces the follow-upstream model list with BandelBanget's live catalog.
pub async fn sync_follow_models(state: &AppState) -> Result<(Vec<Value>, usize, usize), AppError> {
    let live = fetch_live_models(&state.http)
        .await
        .map_err(AppError::internal)?;
    let enabled = live.iter().filter(|model| model_enabled(model)).count();
    let total = live.len();

    let mut follow =
        upstream_repo::find_upstream_by_base_url_and_follow(&state.db.read, BASE_URL).await?;
    if follow.is_none() {
        follow = upstream_repo::find_upstream(&state.db.read, PROVIDER_ID_FOLLOW).await?;
    }

    if let Some(mut follow) = follow {
        follow.models = Some(serialized_models(&live));
        follow.updated_at = now_ms();
        upstream_repo::update_upstream_row(&state.db.write, &follow).await?;
    }

    Ok((live, total, enabled))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_live_model_fields() {
        let raw = json!({
            "id": "deepseek-v4-flash",
            "object": "model",
            "created": 123,
            "owned_by": "bb",
            "enabled": 1,
            "vision": true,
            "grade": "A",
            "modalities": { "input": ["text"] },
        });
        let mapped = map_live_model(&raw);
        assert_eq!(mapped["id"], "deepseek-v4-flash");
        assert_eq!(mapped["name"], "deepseek-v4-flash");
        assert_eq!(mapped["enabled"], true);
        assert_eq!(mapped["vision"], true);
        assert_eq!(mapped["grade"], "A");
        assert_eq!(mapped["created"], 123);
    }

    #[test]
    fn optional_model_fields_are_omitted() {
        let mapped = map_live_model(&json!({ "id": "m" }));
        assert!(mapped.get("created").is_none());
        assert!(mapped.get("modalities").is_none());
        assert_eq!(mapped["enabled"], false);
        assert_eq!(mapped["object"], "model");
    }
}
