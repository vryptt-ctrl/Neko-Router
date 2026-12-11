//! Read queries for telemetry logs, tool logs and aggregates.

use sqlx::SqlitePool;

use crate::platform::db::models::{
    AllTimeModelRow, ModelMetricRow, TelemetryAggregateRow, TelemetryLog, ToolLog,
};

pub async fn recent_logs(
    pool: &SqlitePool,
    limit: i64,
    offset: i64,
) -> Result<Vec<TelemetryLog>, sqlx::Error> {
    sqlx::query_as::<_, TelemetryLog>(
        "SELECT id, client_key_id, client_key_name, upstream_key_id, provider, endpoint, model,
                prompt_tokens, completion_tokens, cached_tokens, total_tokens, status_code,
                duration_ms, is_streaming, error_message, created_at
         FROM telemetry_logs ORDER BY created_at DESC LIMIT ? OFFSET ?",
    )
    .bind(limit)
    .bind(offset)
    .fetch_all(pool)
    .await
}

pub async fn insert_tool_log(pool: &SqlitePool, log: &ToolLog) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO tool_logs
         (id, client_key_id, client_key_name, tool_type, provider, query, url, status_code,
          duration_ms, result_count, content_length, error_message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&log.id)
    .bind(&log.client_key_id)
    .bind(&log.client_key_name)
    .bind(&log.tool_type)
    .bind(&log.provider)
    .bind(&log.query)
    .bind(&log.url)
    .bind(log.status_code)
    .bind(log.duration_ms)
    .bind(log.result_count)
    .bind(log.content_length)
    .bind(&log.error_message)
    .bind(log.created_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn recent_tool_logs(
    pool: &SqlitePool,
    limit: i64,
    offset: i64,
    tool_type: Option<&str>,
) -> Result<Vec<ToolLog>, sqlx::Error> {
    match tool_type {
        Some(tool_type) => {
            sqlx::query_as::<_, ToolLog>(
                "SELECT id, client_key_id, client_key_name, tool_type, provider, query, url,
                        status_code, duration_ms, result_count, content_length, error_message,
                        created_at
                 FROM tool_logs WHERE tool_type = ?
                 ORDER BY created_at DESC LIMIT ? OFFSET ?",
            )
            .bind(tool_type)
            .bind(limit)
            .bind(offset)
            .fetch_all(pool)
            .await
        }
        None => {
            sqlx::query_as::<_, ToolLog>(
                "SELECT id, client_key_id, client_key_name, tool_type, provider, query, url,
                        status_code, duration_ms, result_count, content_length, error_message,
                        created_at
                 FROM tool_logs ORDER BY created_at DESC LIMIT ? OFFSET ?",
            )
            .bind(limit)
            .bind(offset)
            .fetch_all(pool)
            .await
        }
    }
}

/// Per-model 24h metrics used by the model catalog. Exact port of the raw
/// query in `getModelMetrics24h`.
pub async fn model_metrics_since(
    pool: &SqlitePool,
    since: i64,
    client_key_id: Option<&str>,
) -> Result<Vec<ModelMetricRow>, sqlx::Error> {
    let filter = if client_key_id.is_some() {
        " AND client_key_id = ?"
    } else {
        ""
    };
    let sql = format!(
        "SELECT model,
                COUNT(*) as total_requests,
                SUM(CASE WHEN status_code >= 200 AND status_code < 300 THEN 1 ELSE 0 END) as success_requests,
                SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as error_requests,
                AVG(duration_ms) as avg_duration_ms,
                MIN(CASE WHEN status_code >= 200 AND status_code < 300 AND duration_ms > 0 THEN duration_ms ELSE NULL END) as min_duration_ms,
                MAX(CASE WHEN status_code >= 200 AND status_code < 300 THEN duration_ms ELSE NULL END) as max_duration_ms,
                SUM(prompt_tokens) as total_prompt_tokens,
                SUM(completion_tokens) as total_completion_tokens,
                SUM(cached_tokens) as total_cached_tokens,
                SUM(total_tokens) as total_tokens,
                AVG(CASE WHEN status_code >= 200 AND status_code < 300 AND duration_ms > 0 AND completion_tokens > 0 THEN (completion_tokens * 1000.0 / duration_ms) ELSE NULL END) as avg_tps,
                MAX(CASE WHEN status_code >= 200 AND status_code < 300 AND duration_ms > 0 AND completion_tokens > 0 THEN (completion_tokens * 1000.0 / duration_ms) ELSE NULL END) as max_tps,
                MIN(CASE WHEN status_code >= 200 AND status_code < 300 AND duration_ms > 0 AND completion_tokens > 0 THEN (completion_tokens * 1000.0 / duration_ms) ELSE NULL END) as min_tps,
                MAX(created_at) as last_request_at
         FROM telemetry_logs
         WHERE created_at >= ? AND status_code <> 400{filter}
         GROUP BY model"
    );

    let mut query = sqlx::query_as::<_, ModelMetricRow>(&sql).bind(since);
    if let Some(key_id) = client_key_id {
        query = query.bind(key_id);
    }
    query.fetch_all(pool).await
}

pub async fn all_time_by_model(
    pool: &SqlitePool,
    client_key_id: Option<&str>,
) -> Result<Vec<AllTimeModelRow>, sqlx::Error> {
    let filter = if client_key_id.is_some() {
        " WHERE client_key_id = ?"
    } else {
        ""
    };
    let sql = format!(
        "SELECT model,
                coalesce(sum(requests), 0) AS requests,
                coalesce(sum(success_requests), 0) AS success_requests,
                coalesce(sum(prompt_tokens), 0) AS prompt_tokens,
                coalesce(sum(completion_tokens), 0) AS completion_tokens,
                coalesce(sum(cached_tokens), 0) AS cached_tokens,
                coalesce(sum(total_tokens), 0) AS total_tokens,
                coalesce(sum(total_duration_ms), 0) AS total_duration_ms,
                coalesce(max(last_at), 0) AS last_at
         FROM usage_stats{filter}
         GROUP BY model"
    );

    let mut query = sqlx::query_as::<_, AllTimeModelRow>(&sql);
    if let Some(key_id) = client_key_id {
        query = query.bind(key_id);
    }
    query.fetch_all(pool).await
}

pub async fn aggregate_usage_stats(
    pool: &SqlitePool,
) -> Result<Vec<TelemetryAggregateRow>, sqlx::Error> {
    sqlx::query_as::<_, TelemetryAggregateRow>(
        "SELECT model, provider,
                coalesce(sum(requests), 0) AS requests,
                coalesce(sum(success_requests), 0) AS success_requests,
                coalesce(sum(prompt_tokens), 0) AS prompt_tokens,
                coalesce(sum(completion_tokens), 0) AS completion_tokens,
                coalesce(sum(cached_tokens), 0) AS cached_tokens,
                coalesce(sum(total_tokens), 0) AS tokens,
                coalesce(sum(total_duration_ms), 0) AS duration_ms
         FROM usage_stats GROUP BY model, provider",
    )
    .fetch_all(pool)
    .await
}

pub async fn aggregate_logs_since(
    pool: &SqlitePool,
    since: i64,
) -> Result<Vec<TelemetryAggregateRow>, sqlx::Error> {
    sqlx::query_as::<_, TelemetryAggregateRow>(
        "SELECT model, provider,
                count(*) AS requests,
                coalesce(sum(CASE WHEN status_code >= 200 AND status_code < 300 THEN 1 ELSE 0 END), 0) AS success_requests,
                coalesce(sum(prompt_tokens), 0) AS prompt_tokens,
                coalesce(sum(completion_tokens), 0) AS completion_tokens,
                coalesce(sum(cached_tokens), 0) AS cached_tokens,
                coalesce(sum(total_tokens), 0) AS tokens,
                coalesce(sum(duration_ms), 0) AS duration_ms
         FROM telemetry_logs WHERE created_at >= ?
         GROUP BY model, provider",
    )
    .bind(since)
    .fetch_all(pool)
    .await
}
