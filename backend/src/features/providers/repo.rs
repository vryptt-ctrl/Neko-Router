//! Read queries for upstream providers.

use sqlx::SqlitePool;

use crate::platform::db::models::UpstreamKey;

pub async fn list_upstreams(pool: &SqlitePool) -> Result<Vec<UpstreamKey>, sqlx::Error> {
    sqlx::query_as::<_, UpstreamKey>(
        "SELECT id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
                round_robin, weight, follow_upstream, created_at, updated_at
         FROM upstream_keys ORDER BY created_at DESC",
    )
    .fetch_all(pool)
    .await
}

pub async fn find_upstream(
    pool: &SqlitePool,
    id: &str,
) -> Result<Option<UpstreamKey>, sqlx::Error> {
    sqlx::query_as::<_, UpstreamKey>(
        "SELECT id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
                round_robin, weight, follow_upstream, created_at, updated_at
         FROM upstream_keys WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(pool)
    .await
}

pub async fn find_upstream_by_base_url_and_follow(
    pool: &SqlitePool,
    base_url: &str,
) -> Result<Option<UpstreamKey>, sqlx::Error> {
    sqlx::query_as::<_, UpstreamKey>(
        "SELECT id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
                round_robin, weight, follow_upstream, created_at, updated_at
         FROM upstream_keys WHERE base_url = ? AND follow_upstream = 1 LIMIT 1",
    )
    .bind(base_url)
    .fetch_optional(pool)
    .await
}

pub async fn find_upstream_by_name(
    pool: &SqlitePool,
    name: &str,
) -> Result<Option<UpstreamKey>, sqlx::Error> {
    sqlx::query_as::<_, UpstreamKey>(
        "SELECT id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
                round_robin, weight, follow_upstream, created_at, updated_at
         FROM upstream_keys WHERE name = ? LIMIT 1",
    )
    .bind(name)
    .fetch_optional(pool)
    .await
}

pub async fn list_active_by_provider(
    pool: &SqlitePool,
    provider: &str,
) -> Result<Vec<UpstreamKey>, sqlx::Error> {
    sqlx::query_as::<_, UpstreamKey>(
        "SELECT id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
                round_robin, weight, follow_upstream, created_at, updated_at
         FROM upstream_keys WHERE provider = ? AND is_active = 1",
    )
    .bind(provider)
    .fetch_all(pool)
    .await
}

pub async fn insert_upstream(pool: &SqlitePool, row: &UpstreamKey) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO upstream_keys
         (id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
          round_robin, weight, follow_upstream, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&row.id)
    .bind(&row.provider)
    .bind(&row.name)
    .bind(&row.prefix)
    .bind(&row.api_key)
    .bind(&row.api_keys)
    .bind(&row.models)
    .bind(&row.base_url)
    .bind(row.is_active)
    .bind(row.round_robin)
    .bind(row.weight)
    .bind(row.follow_upstream)
    .bind(row.created_at)
    .bind(row.updated_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn update_upstream_row(pool: &SqlitePool, row: &UpstreamKey) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE upstream_keys SET provider = ?, name = ?, prefix = ?, api_key = ?, api_keys = ?,
                models = ?, base_url = ?, is_active = ?, round_robin = ?, weight = ?,
                follow_upstream = ?, updated_at = ? WHERE id = ?",
    )
    .bind(&row.provider)
    .bind(&row.name)
    .bind(&row.prefix)
    .bind(&row.api_key)
    .bind(&row.api_keys)
    .bind(&row.models)
    .bind(&row.base_url)
    .bind(row.is_active)
    .bind(row.round_robin)
    .bind(row.weight)
    .bind(row.follow_upstream)
    .bind(row.updated_at)
    .bind(&row.id)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn delete_upstream(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM upstream_keys WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn list_active(pool: &SqlitePool) -> Result<Vec<UpstreamKey>, sqlx::Error> {
    sqlx::query_as::<_, UpstreamKey>(
        "SELECT id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
                round_robin, weight, follow_upstream, created_at, updated_at
         FROM upstream_keys WHERE is_active = 1",
    )
    .fetch_all(pool)
    .await
}

pub async fn first_active_follow(pool: &SqlitePool) -> Result<Option<UpstreamKey>, sqlx::Error> {
    sqlx::query_as::<_, UpstreamKey>(
        "SELECT id, provider, name, prefix, api_key, api_keys, models, base_url, is_active,
                round_robin, weight, follow_upstream, created_at, updated_at
         FROM upstream_keys WHERE follow_upstream = 1 AND is_active = 1 LIMIT 1",
    )
    .fetch_optional(pool)
    .await
}
