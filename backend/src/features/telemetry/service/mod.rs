//! Telemetry reads (stats, logs) plus the in-flight request registry.

pub mod active;
pub mod retention;

pub use active::{ActiveRequest, ActiveRequestGuard, ActiveRequests};

use std::collections::HashMap;

use serde::Serialize;
use serde_json::json;
use sqlx::SqlitePool;

use crate::features::telemetry::repo;
use crate::platform::db::models::TelemetryAggregateRow;
use crate::platform::pricing::calculate_token_cost;
use crate::platform::util::now_ms;

#[derive(Debug, Clone, Serialize)]
pub struct ModelStatusStats {
    pub model: String,
    pub total_requests: i64,
    pub success_requests: i64,
    pub error_requests: i64,
    pub success_rate: f64,
    pub avg_latency_ms: i64,
    pub min_latency_ms: i64,
    pub max_latency_ms: i64,
    pub avg_tps: f64,
    pub max_tps: f64,
    pub min_tps: f64,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub cached_tokens: i64,
    pub total_tokens: i64,
    pub last_request_at: Option<i64>,
    pub status: &'static str,
}

fn round_to(value: f64, decimals: i32) -> f64 {
    let factor = 10f64.powi(decimals);
    (value * factor).round() / factor
}

pub async fn model_metrics_24h(
    pool: &SqlitePool,
    since_ms: i64,
    client_key_id: Option<&str>,
) -> Result<HashMap<String, ModelStatusStats>, sqlx::Error> {
    let since = now_ms() - since_ms;
    let rows = repo::model_metrics_since(pool, since, client_key_id).await?;

    let mut map = HashMap::new();
    for row in rows {
        let total_requests = row.total_requests;
        let success_requests = row.success_requests.unwrap_or(0);
        let error_requests = row.error_requests.unwrap_or(0);
        let success_rate = if total_requests > 0 {
            round_to(success_requests as f64 / total_requests as f64 * 100.0, 2)
        } else {
            100.0
        };
        let avg_latency_ms = row.avg_duration_ms.unwrap_or(0.0).round() as i64;
        let min_latency_ms = row.min_duration_ms.unwrap_or(0);
        let max_latency_ms = row.max_duration_ms.unwrap_or(0);

        let mut avg_tps = round_to(row.avg_tps.unwrap_or(0.0), 1);
        let completion_tokens = row.total_completion_tokens.unwrap_or(0);
        if avg_tps == 0.0 && completion_tokens > 0 && avg_latency_ms > 0 && total_requests > 0 {
            avg_tps = round_to(
                completion_tokens as f64 / ((avg_latency_ms * total_requests) as f64 / 1000.0),
                1,
            );
        }

        let status = if total_requests > 0 {
            if success_rate >= 95.0 {
                "operational"
            } else if success_rate >= 50.0 {
                "degraded"
            } else {
                "offline"
            }
        } else {
            "idle"
        };

        map.insert(
            row.model.clone(),
            ModelStatusStats {
                model: row.model,
                total_requests,
                success_requests,
                error_requests,
                success_rate,
                avg_latency_ms,
                min_latency_ms,
                max_latency_ms,
                avg_tps,
                max_tps: round_to(row.max_tps.unwrap_or(0.0), 1),
                min_tps: round_to(row.min_tps.unwrap_or(0.0), 1),
                prompt_tokens: row.total_prompt_tokens.unwrap_or(0),
                completion_tokens,
                cached_tokens: row.total_cached_tokens.unwrap_or(0),
                total_tokens: row.total_tokens.unwrap_or(0),
                last_request_at: row.last_request_at,
                status,
            },
        );
    }

    Ok(map)
}

#[derive(Debug, Clone)]
pub struct TelemetryEvent {
    pub client_key_id: Option<String>,
    pub client_key_name: Option<String>,
    pub upstream_key_id: Option<String>,
    pub provider: String,
    pub endpoint: String,
    pub model: String,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub cached_tokens: i64,
    pub total_tokens: i64,
    pub status_code: i64,
    pub duration_ms: i64,
    pub is_streaming: bool,
    pub error_message: Option<String>,
}

/// Fire-and-forget recording: the write pool has a single connection, so
/// spawned tasks are serialized without blocking the proxy hot path.
pub fn record_telemetry(databases: &crate::platform::db::Databases, event: TelemetryEvent) {
    let pool = databases.write.clone();
    tokio::spawn(async move {
        if let Err(error) = persist_telemetry(&pool, &event).await {
            tracing::error!(%error, "failed to record telemetry");
        }
    });
}

pub async fn persist_telemetry(
    pool: &SqlitePool,
    event: &TelemetryEvent,
) -> Result<(), sqlx::Error> {
    let now = now_ms();
    let id = format!("log_{}", uuid::Uuid::new_v4().simple());

    sqlx::query(
        "INSERT INTO telemetry_logs
         (id, client_key_id, client_key_name, upstream_key_id, provider, endpoint, model,
          prompt_tokens, completion_tokens, cached_tokens, total_tokens, status_code,
          duration_ms, is_streaming, error_message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&event.client_key_id)
    .bind(&event.client_key_name)
    .bind(&event.upstream_key_id)
    .bind(&event.provider)
    .bind(&event.endpoint)
    .bind(&event.model)
    .bind(event.prompt_tokens)
    .bind(event.completion_tokens)
    .bind(event.cached_tokens)
    .bind(event.total_tokens)
    .bind(event.status_code)
    .bind(event.duration_ms)
    .bind(if event.is_streaming { 1 } else { 0 })
    .bind(&event.error_message)
    .bind(now)
    .execute(pool)
    .await?;

    let stat_id = format!(
        "{}|{}|{}",
        event.client_key_id.as_deref().unwrap_or("__none__"),
        event.provider,
        event.model
    );
    let success = if (200..300).contains(&event.status_code) {
        1
    } else {
        0
    };

    sqlx::query(
        "INSERT INTO usage_stats
         (id, client_key_id, client_key_name, provider, model, requests, success_requests,
          prompt_tokens, completion_tokens, cached_tokens, total_tokens, total_duration_ms,
          first_at, last_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           client_key_name = excluded.client_key_name,
           requests = usage_stats.requests + 1,
           success_requests = usage_stats.success_requests + excluded.success_requests,
           prompt_tokens = usage_stats.prompt_tokens + excluded.prompt_tokens,
           completion_tokens = usage_stats.completion_tokens + excluded.completion_tokens,
           cached_tokens = usage_stats.cached_tokens + excluded.cached_tokens,
           total_tokens = usage_stats.total_tokens + excluded.total_tokens,
           total_duration_ms = usage_stats.total_duration_ms + excluded.total_duration_ms,
           last_at = excluded.last_at",
    )
    .bind(&stat_id)
    .bind(&event.client_key_id)
    .bind(&event.client_key_name)
    .bind(&event.provider)
    .bind(&event.model)
    .bind(success)
    .bind(event.prompt_tokens)
    .bind(event.completion_tokens)
    .bind(event.cached_tokens)
    .bind(event.total_tokens)
    .bind(event.duration_ms)
    .bind(now)
    .bind(now)
    .execute(pool)
    .await?;

    Ok(())
}

pub async fn increment_client_key_tokens(
    pool: &SqlitePool,
    client_key_id: &str,
    tokens: i64,
) -> Result<(), sqlx::Error> {
    if tokens <= 0 {
        return Ok(());
    }
    sqlx::query("UPDATE client_keys SET used_tokens = used_tokens + ? WHERE id = ?")
        .bind(tokens)
        .bind(client_key_id)
        .execute(pool)
        .await?;
    Ok(())
}

pub fn spawn_increment_client_key_tokens(
    databases: &crate::platform::db::Databases,
    client_key_id: String,
    tokens: i64,
) {
    if tokens <= 0 {
        return;
    }
    let pool = databases.write.clone();
    tokio::spawn(async move {
        if let Err(error) = increment_client_key_tokens(&pool, &client_key_id, tokens).await {
            tracing::error!(%error, "failed to increment client key tokens");
        }
    });
}

/// One `tool_logs` row, mirroring `LogToolTelemetryParams`.
#[derive(Debug, Clone, Default)]
pub struct ToolTelemetryEvent {
    pub client_key_id: Option<String>,
    pub client_key_name: Option<String>,
    pub tool_type: String,
    pub provider: Option<String>,
    pub query: Option<String>,
    pub url: Option<String>,
    pub status_code: i64,
    pub duration_ms: i64,
    pub result_count: Option<i64>,
    pub content_length: Option<i64>,
    pub error_message: Option<String>,
}

/// Fire-and-forget tool telemetry, like `recordToolTelemetry`.
pub fn record_tool_telemetry(
    databases: &crate::platform::db::Databases,
    event: ToolTelemetryEvent,
) {
    let pool = databases.write.clone();
    tokio::spawn(async move {
        let log = crate::platform::db::models::ToolLog {
            id: format!("tool_{}", uuid::Uuid::new_v4().simple()),
            client_key_id: event.client_key_id,
            client_key_name: event.client_key_name,
            tool_type: event.tool_type,
            provider: event.provider,
            query: event.query,
            url: event.url,
            status_code: event.status_code,
            duration_ms: event.duration_ms,
            result_count: event.result_count.unwrap_or(0),
            content_length: event.content_length.unwrap_or(0),
            error_message: event.error_message,
            created_at: now_ms(),
        };
        if let Err(error) = repo::insert_tool_log(&pool, &log).await {
            tracing::error!(%error, "failed to record tool telemetry");
        }
    });
}

pub async fn delete_error_logs(pool: &SqlitePool) -> Result<u64, sqlx::Error> {
    let result = sqlx::query("DELETE FROM telemetry_logs WHERE status_code >= 400")
        .execute(pool)
        .await?;
    Ok(result.rows_affected())
}

pub struct TelemetryStatsOptions {
    pub time_range_ms: Option<i64>,
    pub since: Option<i64>,
    pub all: bool,
}

pub async fn stats(
    pool: &SqlitePool,
    active: &ActiveRequests,
    options: TelemetryStatsOptions,
) -> Result<serde_json::Value, sqlx::Error> {
    let (is_all, since) = if options.all {
        (true, 0)
    } else if let Some(since) = options.since.filter(|value| *value > 0) {
        (false, since)
    } else if let Some(range) = options.time_range_ms {
        if range > 0 {
            (false, now_ms() - range)
        } else if range == 0 {
            (true, 0)
        } else {
            (false, now_ms() - 24 * 60 * 60 * 1000)
        }
    } else {
        (false, now_ms() - 24 * 60 * 60 * 1000)
    };

    let rows: Vec<TelemetryAggregateRow> = if is_all {
        repo::aggregate_usage_stats(pool).await?
    } else {
        repo::aggregate_logs_since(pool, since).await?
    };

    let mut count = 0i64;
    let mut success_count = 0i64;
    let mut prompt_tokens = 0i64;
    let mut completion_tokens = 0i64;
    let mut cached_tokens = 0i64;
    let mut total_tokens = 0i64;
    let mut duration_ms = 0i64;

    for row in &rows {
        count += row.requests;
        success_count += row.success_requests;
        prompt_tokens += row.prompt_tokens;
        completion_tokens += row.completion_tokens;
        cached_tokens += row.cached_tokens;
        total_tokens += row.tokens;
        duration_ms += row.duration_ms;
    }

    let mut total_cost = 0.0;
    let model_stats: Vec<serde_json::Value> = rows
        .iter()
        .map(|row| {
            let prompt = row.prompt_tokens.max(0);
            let completion = row.completion_tokens.max(0);
            let cached = row.cached_tokens.max(0);
            let cost =
                calculate_token_cost(&row.model, prompt as f64, completion as f64, cached as f64);
            total_cost += cost;

            json!({
                "model": row.model,
                "provider": row.provider,
                "requests": row.requests,
                "promptTokens": prompt,
                "completionTokens": completion,
                "cachedTokens": cached,
                "tokens": row.tokens,
                "estimatedCost": cost,
            })
        })
        .collect();

    if total_cost == 0.0 && (prompt_tokens > 0 || completion_tokens > 0) {
        total_cost = calculate_token_cost(
            "default",
            prompt_tokens as f64,
            completion_tokens as f64,
            cached_tokens as f64,
        );
    }

    let avg_duration = if count > 0 {
        duration_ms as f64 / count as f64
    } else {
        0.0
    };

    Ok(json!({
        "totalRequests": count,
        "successRequests": success_count,
        "totalPromptTokens": prompt_tokens,
        "totalCompletionTokens": completion_tokens,
        "totalCachedTokens": cached_tokens,
        "totalTokens": total_tokens,
        "avgDurationMs": avg_duration.round() as i64,
        "estimatedCost": total_cost,
        "modelStats": model_stats,
        "activeUpstreamIds": active.active_upstream_ids(),
        "activeRequestsCount": active.active_count(),
    }))
}
