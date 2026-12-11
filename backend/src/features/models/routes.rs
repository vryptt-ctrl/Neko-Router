//! `GET /api/models`, ported from `src/routes/models.ts`.

use std::collections::HashMap;

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::keys::repo as key_repo;
use crate::features::models::catalog::{self as model_catalog, js_string, DEFAULT_CONTEXT_WINDOW};
use crate::features::telemetry::repo as telemetry_repo;
use crate::features::telemetry::service::{self as telemetry, ModelStatusStats};
use crate::platform::db::models::AllTimeModelRow;
use crate::platform::security::guards::{self, AuthContext};

#[derive(Deserialize)]
struct ModelsQuery {
    #[serde(rename = "keyId")]
    key_id: Option<String>,
}

struct AllTimeStat {
    requests: i64,
    success_requests: i64,
    prompt_tokens: i64,
    completion_tokens: i64,
    cached_tokens: i64,
    total_tokens: i64,
    total_duration_ms: i64,
    last_at: i64,
}

fn build_all_time_map(rows: Vec<AllTimeModelRow>) -> HashMap<String, AllTimeStat> {
    rows.into_iter()
        .map(|row| {
            (
                row.model,
                AllTimeStat {
                    requests: row.requests,
                    success_requests: row.success_requests,
                    prompt_tokens: row.prompt_tokens,
                    completion_tokens: row.completion_tokens,
                    cached_tokens: row.cached_tokens,
                    total_tokens: row.total_tokens,
                    total_duration_ms: row.total_duration_ms,
                    last_at: row.last_at,
                },
            )
        })
        .collect()
}

fn lookup_by_model<'a, T>(
    map: &'a HashMap<String, T>,
    raw_id: &str,
    clean_id: &str,
    root_id: &str,
) -> Option<&'a T> {
    if let Some(value) = map
        .get(raw_id)
        .or_else(|| map.get(clean_id))
        .or_else(|| map.get(root_id))
    {
        return Some(value);
    }

    let target = clean_id.to_lowercase();
    for (key, value) in map {
        let key_clean = if key.contains('/') {
            key.splitn(2, '/').nth(1).unwrap_or("")
        } else {
            key.as_str()
        };
        if key_clean.to_lowercase() == target {
            return Some(value);
        }
    }
    None
}

fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

fn round1(value: f64) -> f64 {
    (value * 10.0).round() / 10.0
}

fn status_rank(status: &str) -> i32 {
    match status {
        "operational" => 0,
        "degraded" => 1,
        "idle" => 2,
        "offline" => 3,
        _ => 9,
    }
}

fn metric_or_default(metric: Option<&ModelStatusStats>) -> Value {
    match metric {
        Some(metric) => json!({
            "total_requests": metric.total_requests,
            "success_requests": metric.success_requests,
            "error_requests": metric.error_requests,
            "success_rate": metric.success_rate,
            "avg_latency_ms": metric.avg_latency_ms,
            "min_latency_ms": metric.min_latency_ms,
            "max_latency_ms": metric.max_latency_ms,
            "avg_tps": metric.avg_tps,
            "min_tps": metric.min_tps,
            "max_tps": metric.max_tps,
            "prompt_tokens": metric.prompt_tokens,
            "completion_tokens": metric.completion_tokens,
            "cached_tokens": metric.cached_tokens,
            "total_tokens": metric.total_tokens,
            "last_request_at": metric.last_request_at,
        }),
        None => json!({
            "total_requests": 0,
            "success_requests": 0,
            "error_requests": 0,
            "success_rate": 100.0,
            "avg_latency_ms": 0,
            "min_latency_ms": 0,
            "max_latency_ms": 0,
            "avg_tps": 0,
            "min_tps": 0,
            "max_tps": 0,
            "prompt_tokens": 0,
            "completion_tokens": 0,
            "cached_tokens": 0,
            "total_tokens": 0,
            "last_request_at": null,
        }),
    }
}

async fn list(
    req: HttpRequest,
    query: web::Query<ModelsQuery>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;
    let key_id = query.key_id.as_deref().unwrap_or("").trim().to_string();

    // Public catalog without a key filter; per-key scoping needs auth.
    if !key_id.is_empty() && !auth.is_admin && auth.api_key.is_none() {
        return Ok(HttpResponse::Unauthorized().json(json!({
            "error": "Unauthorized: filtering by client key requires authentication"
        })));
    }

    let client_key = if key_id.is_empty() {
        None
    } else {
        match key_repo::find_client_key(&state.db.read, &key_id).await? {
            Some(key) => Some(key),
            None => {
                return Ok(HttpResponse::NotFound().json(json!({
                    "error": format!("Client key '{key_id}' not found")
                })))
            }
        }
    };

    let models = match model_catalog::available_models(
        &state.db,
        &state.http,
        client_key.as_ref(),
        Some(req.headers()),
    )
    .await
    {
        Ok(models) => models,
        Err(error) => return Ok(HttpResponse::BadGateway().json(json!({ "error": error.message }))),
    };

    let scoped_key = if key_id.is_empty() {
        None
    } else {
        Some(key_id.as_str())
    };
    let metrics =
        telemetry::model_metrics_24h(&state.db.read, 24 * 60 * 60 * 1000, scoped_key).await?;
    let all_time_map =
        build_all_time_map(telemetry_repo::all_time_by_model(&state.db.read, scoped_key).await?);

    let mut data: Vec<Value> = models
        .into_iter()
        .map(|model| {
            let raw_id = model.get("id").map(js_string).unwrap_or_default();
            let clean_id = if raw_id.contains('/') {
                raw_id.splitn(2, '/').nth(1).unwrap_or("").to_string()
            } else {
                raw_id.clone()
            };
            let root_id = model
                .get("root")
                .map(js_string)
                .unwrap_or_else(|| clean_id.clone());

            let metric = lookup_by_model(&metrics, &raw_id, &clean_id, &root_id);
            let all_time = lookup_by_model(&all_time_map, &raw_id, &clean_id, &root_id);

            let all_time_requests = all_time.map(|a| a.requests).unwrap_or(0);
            let all_time_success_rate = if all_time_requests > 0 {
                round2(
                    all_time.map(|a| a.success_requests).unwrap_or(0) as f64
                        / all_time_requests as f64
                        * 100.0,
                )
            } else {
                100.0
            };
            let all_time_avg_latency = if all_time_requests > 0 {
                (all_time.map(|a| a.total_duration_ms).unwrap_or(0) as f64
                    / all_time_requests as f64)
                    .round() as i64
            } else {
                0
            };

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
                .unwrap_or_else(|| "NekoRouter".to_string());
            let owned_by = model
                .get("owned_by")
                .map(js_string)
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| "NekoRouter".to_string());
            let description = model.get("description").map(js_string).unwrap_or_default();
            let model_type = model
                .get("type")
                .map(js_string)
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| {
                    let embeddings = model
                        .get("capabilities")
                        .and_then(|caps| caps.get("embeddings"))
                        .and_then(Value::as_bool)
                        .unwrap_or(false);
                    if embeddings { "embeddings" } else { "chat" }.to_string()
                });
            // The catalog has already resolved and validated this value.
            let context_window = model
                .get("context_window")
                .and_then(Value::as_i64)
                .unwrap_or(DEFAULT_CONTEXT_WINDOW);
            let context_source = model
                .get("context_source")
                .and_then(Value::as_str)
                .unwrap_or("default");
            let capabilities = model
                .get("capabilities")
                .cloned()
                .unwrap_or_else(|| json!({}));

            json!({
                "id": raw_id,
                "name": name,
                "provider": provider,
                "owned_by": owned_by,
                "description": description,
                "type": model_type,
                "root": root_id,
                "context_window": context_window,
                "context_source": context_source,
                "capabilities": capabilities,
                "status": metric.map(|m| m.status).unwrap_or("idle"),
                "latency_ms": metric.map(|m| m.avg_latency_ms).unwrap_or(0),
                "tps": metric.map(|m| m.avg_tps).unwrap_or(0.0),
                "summary_24h": metric_or_default(metric),
                "all_time": {
                    "total_requests": all_time_requests,
                    "success_requests": all_time.map(|a| a.success_requests).unwrap_or(0),
                    "success_rate": all_time_success_rate,
                    "avg_latency_ms": all_time_avg_latency,
                    "prompt_tokens": all_time.map(|a| a.prompt_tokens).unwrap_or(0),
                    "completion_tokens": all_time.map(|a| a.completion_tokens).unwrap_or(0),
                    "cached_tokens": all_time.map(|a| a.cached_tokens).unwrap_or(0),
                    "total_tokens": all_time.map(|a| a.total_tokens).unwrap_or(0),
                    "last_request_at": all_time.map(|a| a.last_at).filter(|value| *value != 0),
                },
            })
        })
        .collect();

    data.sort_by(|a, b| {
        let status_a = a.get("status").and_then(Value::as_str).unwrap_or("");
        let status_b = b.get("status").and_then(Value::as_str).unwrap_or("");
        let requests_a = a["summary_24h"]["total_requests"].as_i64().unwrap_or(0);
        let requests_b = b["summary_24h"]["total_requests"].as_i64().unwrap_or(0);
        let id_a = a.get("id").and_then(Value::as_str).unwrap_or("");
        let id_b = b.get("id").and_then(Value::as_str).unwrap_or("");

        status_rank(status_a)
            .cmp(&status_rank(status_b))
            .then_with(|| requests_b.cmp(&requests_a))
            .then_with(|| id_a.cmp(id_b))
    });

    let requests_24h: i64 = data
        .iter()
        .map(|model| model["summary_24h"]["total_requests"].as_i64().unwrap_or(0))
        .sum();
    let success_24h: i64 = data
        .iter()
        .map(|model| {
            model["summary_24h"]["success_requests"]
                .as_i64()
                .unwrap_or(0)
        })
        .sum();
    let tokens_24h: i64 = data
        .iter()
        .map(|model| model["summary_24h"]["total_tokens"].as_i64().unwrap_or(0))
        .sum();
    let latency_weighted: f64 = data
        .iter()
        .map(|model| {
            model["summary_24h"]["avg_latency_ms"].as_i64().unwrap_or(0) as f64
                * model["summary_24h"]["total_requests"].as_i64().unwrap_or(0) as f64
        })
        .sum();
    let tps_weighted: f64 = data
        .iter()
        .map(|model| {
            model["summary_24h"]["avg_tps"].as_f64().unwrap_or(0.0)
                * model["summary_24h"]["total_requests"].as_i64().unwrap_or(0) as f64
        })
        .sum();

    let count_with_status = |status: &str| {
        data.iter()
            .filter(|model| model.get("status").and_then(Value::as_str) == Some(status))
            .count()
    };

    let stats = json!({
        "total_models": data.len(),
        "operational_models": count_with_status("operational"),
        "idle_models": count_with_status("idle"),
        "degraded_models": count_with_status("degraded"),
        "offline_models": count_with_status("offline"),
        "requests_24h": requests_24h,
        "success_rate_24h": if requests_24h > 0 { round2(success_24h as f64 / requests_24h as f64 * 100.0) } else { 100.0 },
        "total_tokens_24h": tokens_24h,
        "avg_latency_ms": if requests_24h > 0 { (latency_weighted / requests_24h as f64).round() as i64 } else { 0 },
        "avg_tps": if requests_24h > 0 { round1(tps_weighted / requests_24h as f64) } else { 0.0 },
    });

    let key_json = client_key.as_ref().map(|key| {
        let chars: Vec<char> = key.key.chars().collect();
        let display = if chars.len() > 14 {
            format!(
                "{}...{}",
                chars[..10].iter().collect::<String>(),
                chars[chars.len() - 4..].iter().collect::<String>()
            )
        } else {
            key.key.clone()
        };
        json!({
            "id": key.id,
            "name": key.name,
            "displayKey": display,
            "isActive": key.is_active != 0,
            "isFollowUpstream": key.is_follow_upstream != 0,
            "roundRobinProviders": key.round_robin_providers != 0,
            "allowedProviders": crate::features::providers::service::parse_allowed_providers(Some(&key.allowed_providers)),
            "tokenLimit": key.token_limit,
            "usedTokens": key.used_tokens,
            "rateLimit": key.rate_limit,
        })
    });

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "timestamp": crate::platform::util::now_ms(),
        "window": "24h",
        "key": key_json,
        "stats": stats,
        "models": data,
    })))
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(web::scope("/api/models").route("", web::get().to(list)));
}
