//! Read queries for public model aliases.

use sqlx::SqlitePool;

use crate::platform::db::models::ModelAlias;

pub async fn list_aliases(pool: &SqlitePool) -> Result<Vec<ModelAlias>, sqlx::Error> {
    sqlx::query_as::<_, ModelAlias>(
        "SELECT alias, target, description, enabled, created_at, updated_at
         FROM model_aliases ORDER BY created_at DESC",
    )
    .fetch_all(pool)
    .await
}

pub async fn find(pool: &SqlitePool, alias: &str) -> Result<Option<ModelAlias>, sqlx::Error> {
    sqlx::query_as::<_, ModelAlias>(
        "SELECT alias, target, description, enabled, created_at, updated_at
         FROM model_aliases WHERE alias = ?",
    )
    .bind(alias)
    .fetch_optional(pool)
    .await
}

pub async fn insert_alias(pool: &SqlitePool, row: &ModelAlias) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO model_aliases (alias, target, description, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&row.alias)
    .bind(&row.target)
    .bind(&row.description)
    .bind(row.enabled)
    .bind(row.created_at)
    .bind(row.updated_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn update_alias(
    pool: &SqlitePool,
    alias: &str,
    target: Option<&str>,
    description: Option<Option<&str>>,
    enabled: Option<i64>,
) -> Result<(), sqlx::Error> {
    let current = find(pool, alias).await?;
    let Some(current) = current else {
        return Ok(());
    };

    sqlx::query(
        "UPDATE model_aliases SET target = ?, description = ?, enabled = ?, updated_at = ? WHERE alias = ?",
    )
    .bind(target.unwrap_or(&current.target))
    .bind(description.unwrap_or(current.description.as_deref()))
    .bind(enabled.unwrap_or(current.enabled))
    .bind(crate::platform::util::now_ms())
    .bind(alias)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn delete_alias(pool: &SqlitePool, alias: &str) -> Result<bool, sqlx::Error> {
    let result = sqlx::query("DELETE FROM model_aliases WHERE alias = ?")
        .bind(alias)
        .execute(pool)
        .await?;
    Ok(result.rows_affected() > 0)
}

pub async fn list_enabled(pool: &SqlitePool) -> Result<Vec<ModelAlias>, sqlx::Error> {
    sqlx::query_as::<_, ModelAlias>(
        "SELECT alias, target, description, enabled, created_at, updated_at
         FROM model_aliases WHERE enabled = 1",
    )
    .fetch_all(pool)
    .await
}
