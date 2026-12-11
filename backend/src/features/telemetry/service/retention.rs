//! Log and cache retention, ported from `src/services/telemetry/retention.ts`
//! and `pruneResponseCache` in `src/services/optimizer.ts`.
//!
//! Runs once at startup and then hourly. Telemetry and tool logs follow
//! `TELEMETRY_RETENTION_HOURS` (0 disables pruning); the exact response cache
//! is always pruned so it cannot grow without bound.

use std::time::Duration;

use sqlx::SqlitePool;

use crate::platform::db::Databases;
use crate::platform::util::now_ms;

/// Mirrors `RESPONSE_CACHE_MAX_ENTRIES` in the TypeScript optimizer.
pub const RESPONSE_CACHE_MAX_ENTRIES: i64 = 1000;

const HOUSEKEEPING_INTERVAL: Duration = Duration::from_secs(60 * 60);

fn retention_disabled(retention_hours: f64) -> bool {
    retention_hours.is_nan() || retention_hours <= 0.0
}

/// Deletes telemetry rows older than the retention window. Returns the number
/// of removed rows; a retention of `0` (or less) disables pruning.
pub async fn prune_telemetry_logs(
    pool: &SqlitePool,
    retention_hours: f64,
    now: i64,
) -> Result<u64, sqlx::Error> {
    if retention_disabled(retention_hours) {
        return Ok(0);
    }
    let cutoff = now - (retention_hours * 3_600_000.0) as i64;
    let result = sqlx::query("DELETE FROM telemetry_logs WHERE created_at < ?")
        .bind(cutoff)
        .execute(pool)
        .await?;
    Ok(result.rows_affected())
}

/// Prunes tool-call logs with the same retention window as telemetry logs.
pub async fn prune_tool_logs(
    pool: &SqlitePool,
    retention_hours: f64,
    now: i64,
) -> Result<u64, sqlx::Error> {
    if retention_disabled(retention_hours) {
        return Ok(0);
    }
    let cutoff = now - (retention_hours * 3_600_000.0) as i64;
    let result = sqlx::query("DELETE FROM tool_logs WHERE created_at < ?")
        .bind(cutoff)
        .execute(pool)
        .await?;
    Ok(result.rows_affected())
}

/// Drops expired response-cache rows, then trims the oldest entries above the
/// 1000-row cap. Returns the number of removed rows.
pub async fn prune_response_cache(pool: &SqlitePool, now: i64) -> Result<u64, sqlx::Error> {
    prune_response_cache_with_cap(pool, now, RESPONSE_CACHE_MAX_ENTRIES).await
}

async fn prune_response_cache_with_cap(
    pool: &SqlitePool,
    now: i64,
    max_entries: i64,
) -> Result<u64, sqlx::Error> {
    let mut removed = sqlx::query("DELETE FROM response_cache WHERE expires_at < ?")
        .bind(now)
        .execute(pool)
        .await?
        .rows_affected();

    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM response_cache")
        .fetch_one(pool)
        .await?;
    let overflow = count - max_entries;
    if overflow > 0 {
        removed += sqlx::query(
            "DELETE FROM response_cache WHERE hash IN (
               SELECT hash FROM response_cache ORDER BY created_at ASC LIMIT ?
             )",
        )
        .bind(overflow)
        .execute(pool)
        .await?
        .rows_affected();
    }

    Ok(removed)
}

/// Key guarding the one-time lifetime aggregate backfill, matching
/// `USAGE_BACKFILL_KEY` in the TypeScript retention service.
pub const USAGE_BACKFILL_KEY: &str = "usage_stats_backfill_v1";

pub async fn mark_usage_stats_backfilled(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO usage_meta (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(USAGE_BACKFILL_KEY)
    .bind(now_ms().to_string())
    .execute(pool)
    .await?;
    Ok(())
}

#[derive(sqlx::FromRow)]
struct BackfillRow {
    client_key_id: Option<String>,
    client_key_name: Option<String>,
    provider: String,
    model: String,
    requests: i64,
    success_requests: i64,
    prompt_tokens: i64,
    completion_tokens: i64,
    cached_tokens: i64,
    total_tokens: i64,
    total_duration_ms: i64,
    first_at: i64,
    last_at: i64,
}

/// Rebuilds `usage_stats` from raw telemetry logs. Runs once, guarded by
/// `usage_meta`, so imported/legacy history survives log pruning. `force`
/// is used after importing a database that predates `usage_stats`.
pub async fn backfill_usage_stats(pool: &SqlitePool, force: bool) -> Result<usize, sqlx::Error> {
    if !force {
        let done: Option<String> = sqlx::query_scalar("SELECT value FROM usage_meta WHERE key = ?")
            .bind(USAGE_BACKFILL_KEY)
            .fetch_optional(pool)
            .await?;
        if done.is_some() {
            return Ok(0);
        }
    }

    let rows = sqlx::query_as::<_, BackfillRow>(
        "SELECT client_key_id,
                max(client_key_name) AS client_key_name,
                provider,
                model,
                count(*) AS requests,
                sum(CASE WHEN status_code >= 200 AND status_code < 300 THEN 1 ELSE 0 END) AS success_requests,
                coalesce(sum(prompt_tokens), 0) AS prompt_tokens,
                coalesce(sum(completion_tokens), 0) AS completion_tokens,
                coalesce(sum(cached_tokens), 0) AS cached_tokens,
                coalesce(sum(total_tokens), 0) AS total_tokens,
                coalesce(sum(duration_ms), 0) AS total_duration_ms,
                min(created_at) AS first_at,
                max(created_at) AS last_at
         FROM telemetry_logs
         GROUP BY client_key_id, provider, model",
    )
    .fetch_all(pool)
    .await?;

    let mut tx = pool.begin().await?;
    sqlx::query("DELETE FROM usage_stats")
        .execute(&mut *tx)
        .await?;

    for row in &rows {
        let id = format!(
            "{}|{}|{}",
            row.client_key_id.as_deref().unwrap_or("__none__"),
            row.provider,
            row.model
        );
        sqlx::query(
            "INSERT INTO usage_stats
             (id, client_key_id, client_key_name, provider, model, requests, success_requests,
              prompt_tokens, completion_tokens, cached_tokens, total_tokens, total_duration_ms,
              first_at, last_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(id)
        .bind(&row.client_key_id)
        .bind(&row.client_key_name)
        .bind(&row.provider)
        .bind(&row.model)
        .bind(row.requests)
        .bind(row.success_requests)
        .bind(row.prompt_tokens)
        .bind(row.completion_tokens)
        .bind(row.cached_tokens)
        .bind(row.total_tokens)
        .bind(row.total_duration_ms)
        .bind(row.first_at)
        .bind(row.last_at)
        .execute(&mut *tx)
        .await?;
    }

    sqlx::query(
        "INSERT INTO usage_meta (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(USAGE_BACKFILL_KEY)
    .bind(now_ms().to_string())
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    if !rows.is_empty() {
        tracing::info!(
            "[Telemetry] Backfilled lifetime usage stats for {} model/key combinations.",
            rows.len()
        );
    }
    Ok(rows.len())
}

pub async fn run_housekeeping(databases: &Databases, retention_hours: f64) {
    let now = now_ms();

    if !retention_disabled(retention_hours) {
        match prune_telemetry_logs(&databases.write, retention_hours, now).await {
            Ok(0) => {}
            Ok(removed) => tracing::info!(
                "[Telemetry] Auto-pruned {removed} old telemetry records (retention: {retention_hours}h)."
            ),
            Err(error) => tracing::error!(%error, "failed to prune telemetry logs"),
        }

        match prune_tool_logs(&databases.write, retention_hours, now).await {
            Ok(0) => {}
            Ok(removed) => tracing::info!(
                "[Telemetry] Auto-pruned {removed} old tool log records (retention: {retention_hours}h)."
            ),
            Err(error) => tracing::error!(%error, "failed to prune tool logs"),
        }
    }

    match prune_response_cache(&databases.write, now).await {
        Ok(0) => {}
        Ok(removed) => {
            tracing::info!("[Optimizer] Pruned {removed} response cache entries.")
        }
        Err(error) => tracing::error!(%error, "failed to prune response cache"),
    }
}

/// Runs housekeeping immediately and then every hour in the background.
pub fn spawn_housekeeping(databases: Databases, retention_hours: f64) {
    tokio::spawn(async move {
        run_housekeeping(&databases, retention_hours).await;

        let mut interval = tokio::time::interval(HOUSEKEEPING_INTERVAL);
        interval.tick().await; // the first tick is immediate; already ran once
        loop {
            interval.tick().await;
            run_housekeeping(&databases, retention_hours).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn memory_pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::query(
            "CREATE TABLE telemetry_logs (
                id TEXT PRIMARY KEY,
                client_key_id TEXT,
                client_key_name TEXT,
                provider TEXT NOT NULL DEFAULT 'openai',
                model TEXT NOT NULL DEFAULT 'm',
                prompt_tokens INTEGER NOT NULL DEFAULT 0,
                completion_tokens INTEGER NOT NULL DEFAULT 0,
                cached_tokens INTEGER NOT NULL DEFAULT 0,
                total_tokens INTEGER NOT NULL DEFAULT 0,
                status_code INTEGER NOT NULL DEFAULT 200,
                duration_ms INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
             )",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "CREATE TABLE usage_stats (
                id TEXT PRIMARY KEY,
                client_key_id TEXT,
                client_key_name TEXT,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                requests INTEGER NOT NULL DEFAULT 0,
                success_requests INTEGER NOT NULL DEFAULT 0,
                prompt_tokens INTEGER NOT NULL DEFAULT 0,
                completion_tokens INTEGER NOT NULL DEFAULT 0,
                cached_tokens INTEGER NOT NULL DEFAULT 0,
                total_tokens INTEGER NOT NULL DEFAULT 0,
                total_duration_ms INTEGER NOT NULL DEFAULT 0,
                first_at INTEGER NOT NULL,
                last_at INTEGER NOT NULL
             )",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query("CREATE TABLE usage_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("CREATE TABLE tool_logs (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL)")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "CREATE TABLE response_cache (
                hash TEXT PRIMARY KEY,
                created_at INTEGER NOT NULL,
                expires_at INTEGER NOT NULL
             )",
        )
        .execute(&pool)
        .await
        .unwrap();
        pool
    }

    #[tokio::test]
    async fn retention_removes_only_rows_older_than_cutoff() {
        let pool = memory_pool().await;
        for (id, created_at) in [("old", 1_000i64), ("new", 10_000)] {
            sqlx::query("INSERT INTO telemetry_logs (id, created_at) VALUES (?, ?)")
                .bind(id)
                .bind(created_at)
                .execute(&pool)
                .await
                .unwrap();
            sqlx::query("INSERT INTO tool_logs (id, created_at) VALUES (?, ?)")
                .bind(id)
                .bind(created_at)
                .execute(&pool)
                .await
                .unwrap();
        }

        // 1 hour window at t=3_610_000ms: cutoff is 10_000, so only the
        // row created at 1_000 is old enough.
        assert_eq!(
            prune_telemetry_logs(&pool, 1.0, 3_610_000).await.unwrap(),
            1
        );
        assert_eq!(prune_tool_logs(&pool, 1.0, 3_610_000).await.unwrap(), 1);
        assert_eq!(
            prune_telemetry_logs(&pool, 0.0, 3_610_000).await.unwrap(),
            0,
            "retention 0 disables pruning"
        );

        let remaining: i64 = sqlx::query_scalar("SELECT count(*) FROM telemetry_logs")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(remaining, 1);
    }

    #[tokio::test]
    async fn backfill_rebuilds_usage_stats_once() {
        let pool = memory_pool().await;
        for (id, model, prompt, status, created) in [
            ("a1", "m1", 10i64, 200i64, 1000i64),
            ("a2", "m1", 5, 500, 2000),
            ("b1", "m2", 7, 200, 3000),
        ] {
            sqlx::query(
                "INSERT INTO telemetry_logs
                 (id, client_key_id, client_key_name, provider, model, prompt_tokens,
                  total_tokens, status_code, duration_ms, created_at)
                 VALUES (?, 'ck_1', 'Key', 'openai', ?, ?, ?, ?, 10, ?)",
            )
            .bind(id)
            .bind(model)
            .bind(prompt)
            .bind(prompt)
            .bind(status)
            .bind(created)
            .execute(&pool)
            .await
            .unwrap();
        }

        assert_eq!(backfill_usage_stats(&pool, false).await.unwrap(), 2);

        let requests: i64 = sqlx::query_scalar("SELECT sum(requests) FROM usage_stats")
            .fetch_one(&pool)
            .await
            .unwrap();
        let successes: i64 = sqlx::query_scalar("SELECT sum(success_requests) FROM usage_stats")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(requests, 3);
        assert_eq!(successes, 2);

        // Guarded by usage_meta.
        assert_eq!(backfill_usage_stats(&pool, false).await.unwrap(), 0);
        // Explicit force rebuilds.
        assert_eq!(backfill_usage_stats(&pool, true).await.unwrap(), 2);
    }

    #[tokio::test]
    async fn response_cache_drops_expired_then_oldest_overflow() {
        let pool = memory_pool().await;
        // Expired entry (expires_at < now).
        sqlx::query(
            "INSERT INTO response_cache (hash, created_at, expires_at) VALUES ('expired', 1, 5)",
        )
        .execute(&pool)
        .await
        .unwrap();
        // Four live entries, oldest first.
        for (index, hash) in ["a", "b", "c", "d"].iter().enumerate() {
            sqlx::query(
                "INSERT INTO response_cache (hash, created_at, expires_at) VALUES (?, ?, 999)",
            )
            .bind(hash)
            .bind(10 + index as i64)
            .execute(&pool)
            .await
            .unwrap();
        }

        // Cap of 3: the expired row plus the oldest live row go away.
        let removed = prune_response_cache_with_cap(&pool, 100, 3).await.unwrap();
        assert_eq!(removed, 2);

        let remaining: Vec<String> =
            sqlx::query_scalar("SELECT hash FROM response_cache ORDER BY created_at")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(remaining, vec!["b", "c", "d"]);
    }
}
