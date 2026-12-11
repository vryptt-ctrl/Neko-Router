//! CRUD for per-model context-limit overrides.

use sqlx::SqlitePool;

use crate::db::models::ModelContextOverride;

pub async fn list(pool: &SqlitePool) -> Result<Vec<ModelContextOverride>, sqlx::Error> {
    sqlx::query_as::<_, ModelContextOverride>(
        "SELECT pattern, context_window, max_output_tokens, updated_at
         FROM model_context_overrides ORDER BY pattern",
    )
    .fetch_all(pool)
    .await
}

pub async fn find(
    pool: &SqlitePool,
    pattern: &str,
) -> Result<Option<ModelContextOverride>, sqlx::Error> {
    sqlx::query_as::<_, ModelContextOverride>(
        "SELECT pattern, context_window, max_output_tokens, updated_at
         FROM model_context_overrides WHERE pattern = ?",
    )
    .bind(pattern)
    .fetch_optional(pool)
    .await
}

pub async fn upsert(
    pool: &SqlitePool,
    pattern: &str,
    context_window: i64,
    max_output_tokens: Option<i64>,
    updated_at: i64,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO model_context_overrides
         (pattern, context_window, max_output_tokens, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(pattern) DO UPDATE SET
           context_window = excluded.context_window,
           max_output_tokens = excluded.max_output_tokens,
           updated_at = excluded.updated_at",
    )
    .bind(pattern)
    .bind(context_window)
    .bind(max_output_tokens)
    .bind(updated_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn delete(pool: &SqlitePool, pattern: &str) -> Result<bool, sqlx::Error> {
    let result = sqlx::query("DELETE FROM model_context_overrides WHERE pattern = ?")
        .bind(pattern)
        .execute(pool)
        .await?;
    Ok(result.rows_affected() > 0)
}
