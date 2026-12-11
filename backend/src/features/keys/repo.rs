//! Read queries for client keys and router integration keys.

use sqlx::SqlitePool;

use crate::platform::db::models::{ApiKey, ClientKey, ClientKeyListRow, RouterKeyListRow};

pub async fn find_api_key(pool: &SqlitePool, id: &str) -> Result<Option<ApiKey>, sqlx::Error> {
    sqlx::query_as::<_, ApiKey>(
        "SELECT id, name, key, description, is_active, created_at, last_used_at
         FROM api_keys WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(pool)
    .await
}

pub async fn find_api_key_by_key(
    pool: &SqlitePool,
    key: &str,
) -> Result<Option<ApiKey>, sqlx::Error> {
    sqlx::query_as::<_, ApiKey>(
        "SELECT id, name, key, description, is_active, created_at, last_used_at
         FROM api_keys WHERE key = ?",
    )
    .bind(key)
    .fetch_optional(pool)
    .await
}

pub async fn insert_api_key(pool: &SqlitePool, key: &ApiKey) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO api_keys (id, name, key, description, is_active, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&key.id)
    .bind(&key.name)
    .bind(&key.key)
    .bind(&key.description)
    .bind(key.is_active)
    .bind(key.created_at)
    .bind(key.last_used_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn update_api_key_row(pool: &SqlitePool, key: &ApiKey) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE api_keys SET name = ?, key = ?, description = ?, is_active = ? WHERE id = ?",
    )
    .bind(&key.name)
    .bind(&key.key)
    .bind(&key.description)
    .bind(key.is_active)
    .bind(&key.id)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn delete_api_key(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM api_keys WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn unlink_client_keys(pool: &SqlitePool, api_key_id: &str) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE client_keys SET api_key_id = NULL WHERE api_key_id = ?")
        .bind(api_key_id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn find_client_key(
    pool: &SqlitePool,
    id: &str,
) -> Result<Option<ClientKey>, sqlx::Error> {
    sqlx::query_as::<_, ClientKey>(
        "SELECT id, api_key_id, name, key, is_active, rate_limit, token_limit, used_tokens,
                allowed_providers, round_robin_providers, is_follow_upstream, created_at, last_used_at
         FROM client_keys WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(pool)
    .await
}

pub async fn find_client_key_by_key(
    pool: &SqlitePool,
    key: &str,
) -> Result<Option<ClientKey>, sqlx::Error> {
    sqlx::query_as::<_, ClientKey>(
        "SELECT id, api_key_id, name, key, is_active, rate_limit, token_limit, used_tokens,
                allowed_providers, round_robin_providers, is_follow_upstream, created_at, last_used_at
         FROM client_keys WHERE key = ?",
    )
    .bind(key)
    .fetch_optional(pool)
    .await
}

pub async fn list_all_client_keys(pool: &SqlitePool) -> Result<Vec<ClientKey>, sqlx::Error> {
    sqlx::query_as::<_, ClientKey>(
        "SELECT id, api_key_id, name, key, is_active, rate_limit, token_limit, used_tokens,
                allowed_providers, round_robin_providers, is_follow_upstream, created_at, last_used_at
         FROM client_keys",
    )
    .fetch_all(pool)
    .await
}

pub async fn list_follow_client_keys(pool: &SqlitePool) -> Result<Vec<ClientKey>, sqlx::Error> {
    sqlx::query_as::<_, ClientKey>(
        "SELECT id, api_key_id, name, key, is_active, rate_limit, token_limit, used_tokens,
                allowed_providers, round_robin_providers, is_follow_upstream, created_at, last_used_at
         FROM client_keys WHERE is_follow_upstream = 1",
    )
    .fetch_all(pool)
    .await
}

pub async fn insert_client_key(pool: &SqlitePool, key: &ClientKey) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO client_keys
         (id, api_key_id, name, key, is_active, rate_limit, token_limit, used_tokens,
          allowed_providers, round_robin_providers, is_follow_upstream, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&key.id)
    .bind(&key.api_key_id)
    .bind(&key.name)
    .bind(&key.key)
    .bind(key.is_active)
    .bind(key.rate_limit)
    .bind(key.token_limit)
    .bind(key.used_tokens)
    .bind(&key.allowed_providers)
    .bind(key.round_robin_providers)
    .bind(key.is_follow_upstream)
    .bind(key.created_at)
    .bind(key.last_used_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn update_client_key_row(pool: &SqlitePool, key: &ClientKey) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE client_keys SET api_key_id = ?, name = ?, key = ?, is_active = ?, rate_limit = ?,
                token_limit = ?, used_tokens = ?, allowed_providers = ?, round_robin_providers = ?,
                is_follow_upstream = ? WHERE id = ?",
    )
    .bind(&key.api_key_id)
    .bind(&key.name)
    .bind(&key.key)
    .bind(key.is_active)
    .bind(key.rate_limit)
    .bind(key.token_limit)
    .bind(key.used_tokens)
    .bind(&key.allowed_providers)
    .bind(key.round_robin_providers)
    .bind(key.is_follow_upstream)
    .bind(&key.id)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn delete_client_key(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM client_keys WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn first_api_key(pool: &SqlitePool) -> Result<Option<ApiKey>, sqlx::Error> {
    sqlx::query_as::<_, ApiKey>(
        "SELECT id, name, key, description, is_active, created_at, last_used_at
         FROM api_keys LIMIT 1",
    )
    .fetch_optional(pool)
    .await
}

pub async fn list_client_keys(pool: &SqlitePool) -> Result<Vec<ClientKeyListRow>, sqlx::Error> {
    sqlx::query_as::<_, ClientKeyListRow>(
        "SELECT ck.id, ck.api_key_id, ak.name AS api_key_name, ck.name, ck.key, ck.is_active,
                ck.rate_limit, ck.token_limit, ck.used_tokens, ck.allowed_providers,
                ck.round_robin_providers, ck.is_follow_upstream, ck.created_at, ck.last_used_at,
                (SELECT coalesce(sum(us.requests), 0) FROM usage_stats us
                   WHERE us.client_key_id = ck.id) AS total_requests,
                (SELECT coalesce(sum(us.total_tokens), 0) FROM usage_stats us
                   WHERE us.client_key_id = ck.id) AS total_tokens
         FROM client_keys ck
         LEFT JOIN api_keys ak ON ck.api_key_id = ak.id
         ORDER BY ck.created_at DESC",
    )
    .fetch_all(pool)
    .await
}

pub async fn list_router_keys(pool: &SqlitePool) -> Result<Vec<RouterKeyListRow>, sqlx::Error> {
    sqlx::query_as::<_, RouterKeyListRow>(
        "SELECT ak.id, ak.name, ak.key, ak.description, ak.is_active, ak.created_at,
                ak.last_used_at,
                (SELECT count(*) FROM client_keys ck WHERE ck.api_key_id = ak.id)
                    AS secret_keys_count
         FROM api_keys ak
         ORDER BY ak.created_at DESC",
    )
    .fetch_all(pool)
    .await
}
