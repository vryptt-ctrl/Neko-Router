//! Log and cache retention, ported from `src/services/telemetry/retention.ts`
//! and `pruneResponseCache` in `src/services/optimizer.ts`.
//!
//! Runs once at startup and then hourly. Telemetry and tool logs follow
//! `TELEMETRY_RETENTION_HOURS` (0 disables pruning); the exact response cache
//! is always pruned so it cannot grow without bound.

use std::time::Duration;

use sqlx::SqlitePool;

use crate::db::Databases;
use crate::util::now_ms;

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
            "CREATE TABLE telemetry_logs (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL)",
        )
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
