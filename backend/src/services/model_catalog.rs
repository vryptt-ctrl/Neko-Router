//! Model catalog, ported from `src/services/model-catalog.ts`.
//!
//! Live model discovery from BandelBanget is not ported yet (same deferred
//! item as the upstreams list); every other resolution rule is implemented:
//! prefix handling, pass-through detection, per-client-key permissions, alias
//! rewriting and capability inference.

use std::collections::HashMap;
use std::time::Duration;

use actix_web::http::header::{HeaderMap, AUTHORIZATION};
use serde_json::{json, Map, Value};

use crate::db::models::{ClientKey, ModelAlias, UpstreamKey};
use crate::db::repo::{
    model_aliases as alias_repo, model_context as context_repo, upstreams as upstream_repo,
};
use crate::db::Databases;
use crate::error::AppError;
use crate::services::optimizer::{self, OptimizationSettings};
use crate::services::upstreams::{
    js_truthy, model_enabled, parse_allowed_providers, parse_upstream_key_entries,
    parse_upstream_models,
};
use crate::util::now_ms;

pub use crate::services::model_limits::DEFAULT_CONTEXT_WINDOW;

pub use crate::util::js_string;

fn strip_first_segment(value: &str) -> String {
    if value.contains('/') {
        value.splitn(2, '/').nth(1).unwrap_or("").to_string()
    } else {
        value.to_string()
    }
}

pub fn get_model_capabilities(model_id: &str) -> Value {
    let lower = model_id.to_lowercase();
    let is_embedding = lower.contains("embedding");
    let is_audio = lower.contains("whisper") || lower.contains("tts") || lower.contains("audio");
    let is_image = lower.contains("dall-e") || lower.contains("image");
    let is_reasoning = lower.contains("o1")
        || lower.contains("o3")
        || lower.contains("r1")
        || lower.contains("deepseek-r1")
        || lower.contains("thought");
    let is_vision = lower.contains("vision")
        || lower.contains("4o")
        || lower.contains("claude-3")
        || lower.contains("claude-3.5")
        || lower.contains("claude-3.7")
        || lower.contains("gemini")
        || lower.contains("o1")
        || lower.contains("vl");

    json!({
        "completion": !is_embedding,
        "chat_completion": !is_embedding && !is_audio,
        "embeddings": is_embedding,
        "vision": is_vision,
        "function_calling": !is_embedding && !is_audio && !lower.contains("o1-mini"),
        "tools": !is_embedding && !is_audio && !lower.contains("o1-mini"),
        "tool_choice": !is_embedding && !is_audio && !lower.contains("o1-mini"),
        "json_mode": !is_embedding,
        "json_schema": !is_embedding,
        "streaming": true,
        "reasoning": is_reasoning,
        "image_generation": is_image,
    })
}

pub fn enrich_model(
    prefix: &str,
    model: &Value,
    default_created: Option<i64>,
    context: &crate::services::model_limits::ContextResolver<'_>,
) -> Value {
    let source = model.as_object().cloned().unwrap_or_default();

    let id_value = source.get("id").cloned().unwrap_or(Value::Null);
    let name_value = source.get("name").cloned().unwrap_or(Value::Null);
    let raw_id = if js_truthy(&id_value) {
        js_string(&id_value)
    } else if js_truthy(&name_value) {
        js_string(&name_value)
    } else {
        String::new()
    }
    .trim()
    .to_string();

    let clean_id = strip_first_segment(&raw_id);
    let full_id = if prefix.is_empty() {
        clean_id.clone()
    } else {
        format!("{prefix}/{clean_id}")
    };

    let created = source
        .get("created")
        .and_then(Value::as_f64)
        .map(|value| value as i64)
        .or(default_created)
        .unwrap_or_else(|| now_ms() / 1000);

    let capabilities = match source.get("capabilities") {
        Some(value) if js_truthy(value) => value.clone(),
        _ => get_model_capabilities(&clean_id),
    };
    let model_type = if capabilities
        .get("embeddings")
        .map(js_truthy)
        .unwrap_or(false)
    {
        "embeddings"
    } else {
        "chat"
    };

    let permission_id = format!(
        "modelperm-{}",
        uuid::Uuid::new_v4()
            .simple()
            .to_string()
            .chars()
            .take(16)
            .collect::<String>()
    );

    let name = if js_truthy(&name_value) {
        js_string(&name_value)
    } else {
        clean_id.clone()
    };
    let description = match source.get("description") {
        Some(value) if js_truthy(value) => js_string(value),
        _ => format!(
            "{clean_id} routed via Neko-Router{}",
            if prefix.is_empty() {
                String::new()
            } else {
                format!(" ({prefix})")
            }
        ),
    };
    let provider = if !prefix.is_empty() {
        prefix.to_string()
    } else {
        match source.get("provider") {
            Some(value) if js_truthy(value) => js_string(value),
            _ => "NekoRouter".to_string(),
        }
    };

    let mut object = Map::new();
    object.insert("id".into(), json!(full_id));
    object.insert("object".into(), json!("model"));
    object.insert("created".into(), json!(created));
    object.insert("owned_by".into(), json!("NekoRouter"));
    object.insert("name".into(), json!(name));
    object.insert("description".into(), json!(description));
    object.insert("provider".into(), json!(provider));
    object.insert("type".into(), json!(model_type));
    let limits = context.resolve(&source);
    object.insert("context_window".into(), json!(limits.context_window));
    object.insert("context_length".into(), json!(limits.context_window));
    object.insert("context_source".into(), json!(limits.source.as_str()));
    if let Some(max_output_tokens) = limits.max_output_tokens {
        object.insert("max_output_tokens".into(), json!(max_output_tokens));
    }
    object.insert("capabilities".into(), capabilities);
    object.insert(
        "permission".into(),
        json!([{
            "id": permission_id,
            "object": "model_permission",
            "created": created,
            "allow_create_engine": false,
            "allow_sampling": true,
            "allow_logprobs": true,
            "allow_search_indices": false,
            "allow_view": true,
            "allow_fine_tuning": false,
            "organization": "*",
            "group": null,
            "is_blocking": false,
        }]),
    );
    object.insert("root".into(), json!(clean_id));
    object.insert("parent".into(), Value::Null);

    const EXCLUDED: [&str; 12] = [
        "owned_by",
        "id",
        "object",
        "created",
        "context_window",
        "contextWindow",
        "context_length",
        "contextLength",
        "max_context_tokens",
        "max_tokens",
        "maxTokens",
        "max_output_tokens",
    ];
    for (key, value) in &source {
        if EXCLUDED.contains(&key.as_str()) {
            continue;
        }
        if !object.contains_key(key) {
            object.insert(key.clone(), value.clone());
        }
    }

    Value::Object(object)
}

fn lookup_metric<'a>(
    map: &'a std::collections::HashMap<String, crate::services::telemetry::ModelStatusStats>,
    raw_id: &str,
    clean_id: &str,
    root_id: &str,
) -> Option<&'a crate::services::telemetry::ModelStatusStats> {
    if let Some(value) = map
        .get(raw_id)
        .or_else(|| map.get(clean_id))
        .or_else(|| map.get(root_id))
    {
        return Some(value);
    }

    let target = clean_id.to_lowercase();
    map.iter().find_map(|(key, value)| {
        let key_clean = if key.contains('/') {
            key.splitn(2, '/').nth(1).unwrap_or("")
        } else {
            key.as_str()
        };
        if key_clean.to_lowercase() == target {
            Some(value)
        } else {
            None
        }
    })
}

/// Port of `getModelStatusResponse` (24h health/latency/TPS per model).
pub async fn model_status_response(
    databases: &Databases,
    http: &reqwest::Client,
    client_key: Option<&ClientKey>,
    headers: Option<&HeaderMap>,
    filter_model: &str,
) -> Result<Value, AppError> {
    let models = available_models(databases, http, client_key, headers).await?;
    let metrics =
        crate::services::telemetry::model_metrics_24h(&databases.read, 24 * 60 * 60 * 1000, None)
            .await?;

    let filter = filter_model.trim().to_lowercase();
    let target_models: Vec<Value> = if filter.is_empty() {
        models
    } else {
        let filtered: Vec<Value> = models
            .into_iter()
            .filter(|model| {
                let id = model
                    .get("id")
                    .map(js_string)
                    .unwrap_or_default()
                    .to_lowercase();
                let name = model
                    .get("name")
                    .map(js_string)
                    .unwrap_or_default()
                    .to_lowercase();
                let root = model
                    .get("root")
                    .map(js_string)
                    .unwrap_or_default()
                    .to_lowercase();
                id == filter || name == filter || root == filter
            })
            .collect();

        if filtered.is_empty() {
            return Err(AppError::not_found(format!(
                "Model '{filter_model}' does not exist or is not accessible with the provided credentials."
            ))
            .openai()
            .with_type("invalid_request_error")
            .with_param("model")
            .with_code("model_not_found"));
        }
        filtered
    };

    let data: Vec<Value> = target_models
        .into_iter()
        .map(|model| {
            let raw_id = model.get("id").map(js_string).unwrap_or_default();
            let clean_id = strip_first_segment(&raw_id);
            let root_id = model
                .get("root")
                .map(js_string)
                .unwrap_or_else(|| clean_id.clone());

            let metric = lookup_metric(&metrics, &raw_id, &clean_id, &root_id);
            let total_requests = metric.map(|m| m.total_requests).unwrap_or(0);
            let success_requests = metric.map(|m| m.success_requests).unwrap_or(0);
            let error_requests = metric.map(|m| m.error_requests).unwrap_or(0);
            let success_rate = metric
                .map(|m| m.success_rate)
                .unwrap_or(if total_requests > 0 { 0.0 } else { 100.0 });
            let avg_latency_ms = metric.map(|m| m.avg_latency_ms).unwrap_or(0);
            let avg_tps = metric.map(|m| m.avg_tps).unwrap_or(0.0);
            let status = metric.map(|m| m.status).unwrap_or("idle");

            let name = model
                .get("name")
                .map(js_string)
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| clean_id.clone());
            let provider = model
                .get("provider")
                .map(js_string)
                .filter(|value| !value.is_empty())
                .or_else(|| {
                    model
                        .get("owned_by")
                        .map(js_string)
                        .filter(|value| !value.is_empty())
                })
                .unwrap_or_else(|| "openai".to_string());
            // The catalog has already resolved and validated this value.
            let context_window = model
                .get("context_window")
                .and_then(Value::as_i64)
                .unwrap_or(DEFAULT_CONTEXT_WINDOW);
            let context_source = model
                .get("context_source")
                .and_then(Value::as_str)
                .unwrap_or("default");

            json!({
                "id": raw_id,
                "model": raw_id,
                "name": name,
                "provider": provider,
                "status": status,
                "latency_ms": avg_latency_ms,
                "tps": avg_tps,
                "is_available": true,
                "context_window": context_window,
                "context_source": context_source,
                "summary_24h": {
                    "total_requests": total_requests,
                    "success_requests": success_requests,
                    "error_requests": error_requests,
                    "success_rate": success_rate,
                    "avg_latency_ms": avg_latency_ms,
                    "min_latency_ms": metric.map(|m| m.min_latency_ms).unwrap_or(0),
                    "max_latency_ms": metric.map(|m| m.max_latency_ms).unwrap_or(0),
                    "avg_tps": avg_tps,
                    "min_tps": metric.map(|m| m.min_tps).unwrap_or(0.0),
                    "max_tps": metric.map(|m| m.max_tps).unwrap_or(0.0),
                    "prompt_tokens": metric.map(|m| m.prompt_tokens).unwrap_or(0),
                    "completion_tokens": metric.map(|m| m.completion_tokens).unwrap_or(0),
                    "cached_tokens": metric.map(|m| m.cached_tokens).unwrap_or(0),
                    "total_tokens": metric.map(|m| m.total_tokens).unwrap_or(0),
                    "last_request_at": metric.and_then(|m| m.last_request_at),
                },
            })
        })
        .collect();

    Ok(json!({
        "object": "list",
        "window": "24h",
        "window_seconds": 86_400,
        "timestamp": crate::util::iso8601_now(),
        "total_models": data.len(),
        "data": data,
    }))
}

#[derive(Default)]
struct OrderedModels {
    order: Vec<String>,
    values: HashMap<String, Value>,
}

impl OrderedModels {
    fn set(&mut self, id: String, value: Value) {
        if !self.values.contains_key(&id) {
            self.order.push(id.clone());
        }
        self.values.insert(id, value);
    }

    fn into_values(self) -> Vec<Value> {
        self.order
            .into_iter()
            .filter_map(|id| self.values.get(&id).cloned())
            .collect()
    }
}

pub fn apply_model_aliases(models: Vec<Value>, aliases: &[ModelAlias]) -> Vec<Value> {
    if aliases.is_empty() {
        return models;
    }

    let mut removed = std::collections::HashSet::new();
    let mut additions = Vec::new();

    for row in aliases {
        let target = row.target.to_lowercase();
        let matches: Vec<usize> = models
            .iter()
            .enumerate()
            .filter(|(_, model)| {
                let id = model
                    .get("id")
                    .map(js_string)
                    .unwrap_or_default()
                    .to_lowercase();
                let root = model
                    .get("root")
                    .map(js_string)
                    .unwrap_or_default()
                    .to_lowercase();
                id == target || root == target
            })
            .map(|(index, _)| index)
            .collect();

        if matches.is_empty() {
            continue;
        }

        for index in &matches {
            removed.insert(*index);
        }

        let mut addition = models[matches[0]].clone();
        if let Value::Object(object) = &mut addition {
            object.insert("id".into(), json!(row.alias));
            object.insert("name".into(), json!(row.alias));
            object.insert("root".into(), json!(row.target));
            object.insert("alias_of".into(), json!(row.target));
        }
        additions.push(addition);
    }

    if additions.is_empty() {
        return models;
    }

    let mut result: Vec<Value> = models
        .into_iter()
        .enumerate()
        .filter(|(index, _)| !removed.contains(index))
        .map(|(_, model)| model)
        .collect();
    result.extend(additions);
    result
}

async fn active_upstreams(
    databases: &Databases,
    provider: &str,
) -> Result<Vec<UpstreamKey>, AppError> {
    let rows = upstream_repo::list_active_by_provider(&databases.read, provider).await?;
    Ok(rows
        .into_iter()
        .filter(|upstream| upstream.is_active != 0)
        .filter(|upstream| {
            let entries =
                parse_upstream_key_entries(upstream.api_keys.as_deref(), &upstream.api_key);
            entries.is_empty() || entries.iter().any(|entry| entry.is_active)
        })
        .collect())
}

fn push_upstream_models(
    map: &mut OrderedModels,
    upstream: &UpstreamKey,
    settings: &OptimizationSettings,
    context: &crate::services::model_limits::ContextResolver<'_>,
) {
    let prefix = if settings.model_prefix_enabled {
        upstream.prefix.as_deref().unwrap_or("").trim()
    } else {
        ""
    };
    for model in parse_upstream_models(upstream.models.as_deref()) {
        if model_enabled(&model) {
            let enriched = enrich_model(prefix, &model, None, context);
            let id = enriched.get("id").map(js_string).unwrap_or_default();
            map.set(id, enriched);
        }
    }
}

pub async fn available_models(
    databases: &Databases,
    http: &reqwest::Client,
    client_key: Option<&ClientKey>,
    headers: Option<&HeaderMap>,
) -> Result<Vec<Value>, AppError> {
    let settings = optimizer::get_settings(&databases.read).await;
    let context_overrides = context_repo::list(&databases.read).await?;
    let context = crate::services::model_limits::ContextResolver::new(
        settings.default_context_window,
        &context_overrides,
    );

    let auth_header = headers
        .and_then(|headers| headers.get(AUTHORIZATION))
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let x_api_key = headers
        .and_then(|headers| headers.get("x-api-key"))
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);

    let passed_key = match &auth_header {
        Some(value) if value.starts_with("Bearer ") => Some(value[7..].trim().to_string()),
        _ => x_api_key.map(|value| value.trim().to_string()),
    };

    let follow_upstream = upstream_repo::first_active_follow(&databases.read).await?;
    let allowed_providers = client_key
        .map(|key| parse_allowed_providers(Some(&key.allowed_providers)))
        .unwrap_or_default();
    let follow_id = follow_upstream.as_ref().map(|upstream| upstream.id.clone());

    let is_pass_through = client_key
        .map(|key| {
            key.is_follow_upstream == 1
                || key.key == "bb-default"
                || (follow_id.is_some()
                    && !allowed_providers.is_empty()
                    && allowed_providers.iter().all(|id| {
                        Some(id.as_str()) == follow_id.as_deref() || id == "up_bandelbanget_follow"
                    }))
        })
        .unwrap_or(false);

    if is_pass_through {
        if let Some(follow) = follow_upstream.as_ref() {
            let target_base = follow
                .base_url
                .clone()
                .unwrap_or_else(|| "https://bandelbanget.xyz/v1".to_string())
                .trim_end_matches('/')
                .to_string();
            let target_url = if target_base.ends_with("/v1") {
                format!("{target_base}/models")
            } else {
                format!("{target_base}/v1/models")
            };

            let auth_to_send = match passed_key.as_deref() {
                Some(key) if key != "bb-default" && !key.starts_with("sk-neko-") => {
                    format!("Bearer {key}")
                }
                _ if !follow.api_key.is_empty() => format!("Bearer {}", follow.api_key),
                _ => auth_header
                    .clone()
                    .unwrap_or_else(|| "Bearer bb-default".to_string()),
            };

            match http
                .get(&target_url)
                .header("Authorization", auth_to_send)
                .header("Accept", "application/json")
                .timeout(Duration::from_secs(15))
                .send()
                .await
            {
                Ok(response) if response.status().is_success() => {
                    if let Ok(data) = response.json::<Value>().await {
                        if let Some(items) = data.get("data").and_then(Value::as_array) {
                            let models: Vec<Value> = items
                                .iter()
                                .map(|item| {
                                    let mut object = item.as_object().cloned().unwrap_or_default();
                                    object.insert("owned_by".into(), json!("NekoRouter"));
                                    let limits = context.resolve(&object);
                                    object.insert(
                                        "context_window".into(),
                                        json!(limits.context_window),
                                    );
                                    object.insert(
                                        "context_length".into(),
                                        json!(limits.context_window),
                                    );
                                    object.insert(
                                        "context_source".into(),
                                        json!(limits.source.as_str()),
                                    );
                                    if let Some(max_output_tokens) = limits.max_output_tokens {
                                        object.insert(
                                            "max_output_tokens".into(),
                                            json!(max_output_tokens),
                                        );
                                    }
                                    Value::Object(object)
                                })
                                .collect();
                            let aliases = alias_repo::list_enabled(&databases.read).await?;
                            return Ok(apply_model_aliases(models, &aliases));
                        }
                    }
                }
                Ok(response) => {
                    tracing::warn!(
                        status = %response.status(),
                        "pass-through /models upstream responded with an error"
                    );
                }
                Err(error) => {
                    tracing::error!(%error, "failed to proxy /v1/models to upstream");
                }
            }

            // The BandelBanget live-model fallback is not ported yet.
            return Ok(Vec::new());
        }
    }

    let mut all_active = active_upstreams(databases, "openai").await?;
    all_active.extend(active_upstreams(databases, "anthropic").await?);
    if all_active.is_empty() {
        return Ok(Vec::new());
    }

    let mut enabled = OrderedModels::default();

    if let Some(key) = client_key {
        let allowed = parse_allowed_providers(Some(&key.allowed_providers));
        if allowed.is_empty() {
            return Ok(Vec::new());
        }

        let has_specific_upstream_ids = allowed.iter().any(|id| id.starts_with("up_"));
        for upstream in all_active.iter().filter(|upstream| {
            if has_specific_upstream_ids {
                allowed.contains(&upstream.id)
            } else {
                allowed.contains(&upstream.id) || allowed.contains(&upstream.provider)
            }
        }) {
            if upstream.follow_upstream != 0 {
                // Live models from the follow upstream require the
                // BandelBanget helper, deferred with the other live fetches.
                continue;
            }
            push_upstream_models(&mut enabled, upstream, &settings, &context);
        }

        let aliases = alias_repo::list_enabled(&databases.read).await?;
        return Ok(apply_model_aliases(enabled.into_values(), &aliases));
    }

    for upstream in &all_active {
        if upstream.follow_upstream != 0 {
            continue;
        }
        push_upstream_models(&mut enabled, upstream, &settings, &context);
    }

    // Follow upstream live models are deferred (see above).

    let aliases = alias_repo::list_enabled(&databases.read).await?;
    Ok(apply_model_aliases(enabled.into_values(), &aliases))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_vendor_prefix_and_applies_router_prefix() {
        let model = json!({ "id": "deepseek-ai/deepseek-chat", "enabled": true });
        let context =
            crate::services::model_limits::ContextResolver::new(DEFAULT_CONTEXT_WINDOW, &[]);
        let enriched = enrich_model("hive", &model, Some(123), &context);
        assert_eq!(enriched["id"], "hive/deepseek-chat");
        assert_eq!(enriched["root"], "deepseek-chat");
        assert_eq!(enriched["created"], 123);
        assert_eq!(enriched["owned_by"], "NekoRouter");
    }

    #[test]
    fn context_limit_is_resolved_from_upstream_metadata() {
        let model = json!({
            "id": "mystery-model",
            "context_length": 32_000,
            "max_output_tokens": 4_096,
        });
        let context =
            crate::services::model_limits::ContextResolver::new(DEFAULT_CONTEXT_WINDOW, &[]);
        let enriched = enrich_model("", &model, None, &context);
        assert_eq!(enriched["context_window"], 32_000);
        assert_eq!(enriched["context_length"], 32_000);
        assert_eq!(enriched["context_source"], "upstream");
        assert_eq!(enriched["max_output_tokens"], 4_096);
    }

    #[test]
    fn capabilities_are_inferred() {
        let caps = get_model_capabilities("text-embedding-3-small");
        assert_eq!(caps["embeddings"], true);
        assert_eq!(caps["chat_completion"], false);

        let caps = get_model_capabilities("gpt-4o");
        assert_eq!(caps["vision"], true);
        assert_eq!(caps["streaming"], true);
    }

    #[test]
    fn aliases_replace_matching_entries() {
        let models = vec![
            json!({ "id": "a/model", "root": "model", "object": "model" }),
            json!({ "id": "other", "root": "other" }),
        ];
        let aliases = vec![ModelAlias {
            alias: "friendly".into(),
            target: "model".into(),
            description: None,
            enabled: 1,
            created_at: 0,
            updated_at: 0,
        }];
        let result = apply_model_aliases(models, &aliases);
        assert_eq!(result.len(), 2);
        assert_eq!(result[0]["id"], "other");
        assert_eq!(result[1]["id"], "friendly");
        assert_eq!(result[1]["alias_of"], "model");
    }
}
