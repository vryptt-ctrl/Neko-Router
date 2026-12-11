//! SQL for users, invites and credential validation.

use sqlx::SqlitePool;

use crate::platform::db::models::{ApiKey, ClientKey, Invite, User};

pub async fn has_any_user(pool: &SqlitePool) -> Result<bool, sqlx::Error> {
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
        .fetch_one(pool)
        .await?;
    Ok(count > 0)
}

pub async fn count_owners(pool: &SqlitePool) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE role = 'owner' AND is_active = 1")
        .fetch_one(pool)
        .await
}

/// Earliest active owner, used to attribute invites created by MCP tools,
/// which do not carry the caller's user id.
pub async fn first_active_owner_id(pool: &SqlitePool) -> Result<Option<String>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT id FROM users WHERE role = 'owner' AND is_active = 1
         ORDER BY created_at ASC, id ASC LIMIT 1",
    )
    .fetch_optional(pool)
    .await
}

pub async fn find_by_username(
    pool: &SqlitePool,
    username: &str,
) -> Result<Option<User>, sqlx::Error> {
    sqlx::query_as::<_, User>(
        "SELECT id, username, password_hash, role, is_active, token_version, created_at, last_login_at
         FROM users WHERE username = ?",
    )
    .bind(username)
    .fetch_optional(pool)
    .await
}

pub async fn find_by_id(pool: &SqlitePool, id: &str) -> Result<Option<User>, sqlx::Error> {
    sqlx::query_as::<_, User>(
        "SELECT id, username, password_hash, role, is_active, token_version, created_at, last_login_at
         FROM users WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(pool)
    .await
}

pub async fn list_users(pool: &SqlitePool) -> Result<Vec<User>, sqlx::Error> {
    sqlx::query_as::<_, User>(
        "SELECT id, username, password_hash, role, is_active, token_version, created_at, last_login_at
         FROM users ORDER BY created_at DESC",
    )
    .fetch_all(pool)
    .await
}

pub async fn insert_user(pool: &SqlitePool, user: &User) -> Result<(), sqlx::Error> {
    let mut conn = pool.acquire().await?;
    insert_user_on(&mut conn, user).await
}

pub async fn insert_user_on(
    conn: &mut sqlx::SqliteConnection,
    user: &User,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO users (id, username, password_hash, role, is_active, token_version, created_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&user.id)
    .bind(&user.username)
    .bind(&user.password_hash)
    .bind(&user.role)
    .bind(user.is_active)
    .bind(user.token_version)
    .bind(user.created_at)
    .bind(user.last_login_at)
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn update_password(
    pool: &SqlitePool,
    user_id: &str,
    password_hash: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?",
    )
    .bind(password_hash)
    .bind(user_id)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn touch_last_login(pool: &SqlitePool, user_id: &str) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE users SET last_login_at = ? WHERE id = ?")
        .bind(crate::platform::util::now_ms())
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn update_role_active(
    pool: &SqlitePool,
    user_id: &str,
    role: &str,
    is_active: i64,
    invalidate_tokens: bool,
) -> Result<(), sqlx::Error> {
    let bump = if invalidate_tokens { 1 } else { 0 };
    sqlx::query(
        "UPDATE users SET role = ?, is_active = ?, token_version = token_version + ? WHERE id = ?",
    )
    .bind(role)
    .bind(is_active)
    .bind(bump)
    .bind(user_id)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn delete_user(pool: &SqlitePool, user_id: &str) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM users WHERE id = ?")
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn bump_token_version(pool: &SqlitePool, user_id: &str) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE users SET token_version = token_version + 1 WHERE id = ?")
        .bind(user_id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn validate_api_key(pool: &SqlitePool, key: &str) -> Result<Option<ApiKey>, sqlx::Error> {
    if key.is_empty() {
        return Ok(None);
    }
    let record = sqlx::query_as::<_, ApiKey>(
        "SELECT id, name, key, description, is_active, created_at, last_used_at
         FROM api_keys WHERE key = ?",
    )
    .bind(key)
    .fetch_optional(pool)
    .await?;

    match record {
        Some(record) if record.is_active != 0 => {
            let _ = sqlx::query("UPDATE api_keys SET last_used_at = ? WHERE id = ?")
                .bind(crate::platform::util::now_ms())
                .bind(&record.id)
                .execute(pool)
                .await;
            Ok(Some(record))
        }
        _ => Ok(None),
    }
}

pub async fn validate_client_key(
    pool: &SqlitePool,
    key: &str,
) -> Result<Option<ClientKey>, sqlx::Error> {
    if key.is_empty() {
        return Ok(None);
    }
    let record = sqlx::query_as::<_, ClientKey>(
        "SELECT id, api_key_id, name, key, is_active, rate_limit, token_limit, used_tokens,
                allowed_providers, round_robin_providers, is_follow_upstream, created_at, last_used_at
         FROM client_keys WHERE key = ?",
    )
    .bind(key)
    .fetch_optional(pool)
    .await?;

    match record {
        Some(record) if record.is_active != 0 => {
            let _ = sqlx::query("UPDATE client_keys SET last_used_at = ? WHERE id = ?")
                .bind(crate::platform::util::now_ms())
                .bind(&record.id)
                .execute(pool)
                .await;
            Ok(Some(record))
        }
        _ => Ok(None),
    }
}

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------

pub async fn insert_invite(pool: &SqlitePool, invite: &Invite) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO invites (id, code_hash, role, created_by, expires_at, used_by, used_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&invite.id)
    .bind(&invite.code_hash)
    .bind(&invite.role)
    .bind(&invite.created_by)
    .bind(invite.expires_at)
    .bind(&invite.used_by)
    .bind(invite.used_at)
    .bind(invite.created_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn find_invite_by_code_hash(
    pool: &SqlitePool,
    code_hash: &str,
) -> Result<Option<Invite>, sqlx::Error> {
    sqlx::query_as::<_, Invite>(
        "SELECT id, code_hash, role, created_by, expires_at, used_by, used_at, created_at
         FROM invites WHERE code_hash = ?",
    )
    .bind(code_hash)
    .fetch_optional(pool)
    .await
}

pub async fn claim_invite(
    pool: &SqlitePool,
    invite_id: &str,
    claim_id: &str,
) -> Result<bool, sqlx::Error> {
    let result = sqlx::query(
        "UPDATE invites SET used_by = ?, used_at = ? WHERE id = ? AND used_by IS NULL AND used_at IS NULL",
    )
    .bind(claim_id)
    .bind(crate::platform::util::now_ms())
    .bind(invite_id)
    .execute(pool)
    .await?;
    Ok(result.rows_affected() == 1)
}

pub async fn finalize_invite(
    pool: &SqlitePool,
    invite_id: &str,
    user_id: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE invites SET used_by = ? WHERE id = ?")
        .bind(user_id)
        .bind(invite_id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn release_invite(pool: &SqlitePool, invite_id: &str) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE invites SET used_by = NULL, used_at = NULL WHERE id = ?")
        .bind(invite_id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn list_invites(pool: &SqlitePool) -> Result<Vec<Invite>, sqlx::Error> {
    sqlx::query_as::<_, Invite>(
        "SELECT id, code_hash, role, created_by, expires_at, used_by, used_at, created_at
         FROM invites ORDER BY created_at DESC",
    )
    .fetch_all(pool)
    .await
}

pub async fn revoke_invite(pool: &SqlitePool, invite_id: &str) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM invites WHERE id = ?")
        .bind(invite_id)
        .execute(pool)
        .await?;
    Ok(())
}
