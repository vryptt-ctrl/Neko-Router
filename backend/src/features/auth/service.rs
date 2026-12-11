//! Auth domain logic ported from `src/services/auth.ts`: user creation,
//! invite codes, and Cloudflare Turnstile verification.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand::RngCore;
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;

use crate::config::Config;
use crate::error::AppError;
use crate::platform::db::models::{Invite, InviteView, PublicUser, User};
use crate::platform::db::repo::users;
use crate::platform::security::password;
use crate::platform::util::now_ms;

pub fn normalize_username(username: &str) -> String {
    username.trim().to_lowercase()
}

pub fn valid_username(username: &str) -> bool {
    let length = username.chars().count();
    (3..=32).contains(&length)
        && username
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '_' | '.' | '-'))
}

pub enum CreateUserOutcome {
    Created(User),
    Failed(String),
}

pub async fn create_user(
    read: &SqlitePool,
    write: &SqlitePool,
    username: &str,
    password_text: &str,
    role: &str,
    only_if_no_users: bool,
) -> Result<CreateUserOutcome, AppError> {
    let username = normalize_username(username);

    if !valid_username(&username) {
        return Ok(CreateUserOutcome::Failed(
            "Username must be 3-32 characters and contain only letters, numbers, dots, dashes or underscores"
                .to_string(),
        ));
    }

    if password_text.chars().count() < 8 {
        return Ok(CreateUserOutcome::Failed(
            "Password must be at least 8 characters".to_string(),
        ));
    }

    if users::find_by_username(read, &username).await?.is_some() {
        return Ok(CreateUserOutcome::Failed(
            "Username is already taken".to_string(),
        ));
    }

    let password_hash = password::hash(password_text.to_string()).await?;

    let user = User {
        id: format!("usr_{}", uuid::Uuid::new_v4()),
        username,
        password_hash,
        role: role.to_string(),
        is_active: 1,
        token_version: 0,
        created_at: now_ms(),
        last_login_at: None,
    };

    // First-owner setup must be atomic. The Bun backend relied on its
    // single-threaded event loop; here two concurrent setup requests could
    // both pass a separate "any user?" check. The writer pool has exactly one
    // connection, so the transaction serializes the check and the insert.
    if only_if_no_users {
        let mut tx = write.begin().await?;
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users")
            .fetch_one(&mut *tx)
            .await?;
        if count > 0 {
            tx.rollback().await?;
            return Ok(CreateUserOutcome::Failed(
                "Setup has already been completed".to_string(),
            ));
        }

        users::insert_user_on(&mut tx, &user).await?;
        tx.commit().await?;
        return Ok(CreateUserOutcome::Created(user));
    }

    users::insert_user(write, &user).await?;
    Ok(CreateUserOutcome::Created(user))
}

pub async fn verify_user_password(user: &User, password_text: &str) -> bool {
    if user.password_hash.is_empty() || password_text.is_empty() {
        return false;
    }
    password::verify(password_text.to_string(), user.password_hash.clone()).await
}

pub async fn update_user_password(
    read: &SqlitePool,
    write: &SqlitePool,
    user_id: &str,
    new_password: &str,
) -> Result<Result<(), String>, AppError> {
    if new_password.chars().count() < 8 {
        return Ok(Err("Password must be at least 8 characters".to_string()));
    }
    if users::find_by_id(read, user_id).await?.is_none() {
        return Ok(Err("User not found".to_string()));
    }

    let hash = password::hash(new_password.to_string()).await?;
    users::update_password(write, user_id, &hash).await?;
    Ok(Ok(()))
}

// ---------------------------------------------------------------------------
// Owner-only user management (shared by `/api/users` and the MCP tools)
// ---------------------------------------------------------------------------

pub enum UpdateUserOutcome {
    Updated(PublicUser),
    NotFound,
    SelfTarget,
    InvalidRole,
    LastOwner,
}

pub async fn update_user(
    read: &SqlitePool,
    write: &SqlitePool,
    caller_id: Option<&str>,
    target_id: &str,
    role: Option<&str>,
    is_active: Option<bool>,
) -> Result<UpdateUserOutcome, AppError> {
    let Some(target) = users::find_by_id(read, target_id).await? else {
        return Ok(UpdateUserOutcome::NotFound);
    };

    if caller_id.map(|id| id == target.id).unwrap_or(false) {
        return Ok(UpdateUserOutcome::SelfTarget);
    }

    if let Some(role) = role {
        if role != "owner" && role != "admin" {
            return Ok(UpdateUserOutcome::InvalidRole);
        }
    }

    let next_role = role
        .map(str::to_string)
        .unwrap_or_else(|| target.role.clone());
    let next_active = is_active.unwrap_or(target.is_active != 0);

    let loses_owner = target.role == "owner" && (next_role != "owner" || !next_active);
    if loses_owner && users::count_owners(read).await? <= 1 {
        return Ok(UpdateUserOutcome::LastOwner);
    }

    let invalidate =
        next_role != target.role || (if next_active { 1 } else { 0 }) != target.is_active;
    users::update_role_active(
        write,
        &target.id,
        &next_role,
        if next_active { 1 } else { 0 },
        invalidate,
    )
    .await?;

    let updated = users::find_by_id(read, &target.id)
        .await?
        .ok_or_else(|| AppError::internal("User disappeared after update"))?;
    Ok(UpdateUserOutcome::Updated(PublicUser::from(&updated)))
}

pub enum ResetPasswordOutcome {
    Reset,
    NotFound,
    Invalid(String),
}

pub async fn reset_user_password(
    read: &SqlitePool,
    write: &SqlitePool,
    user_id: &str,
    new_password: &str,
) -> Result<ResetPasswordOutcome, AppError> {
    if users::find_by_id(read, user_id).await?.is_none() {
        return Ok(ResetPasswordOutcome::NotFound);
    }

    match update_user_password(read, write, user_id, new_password).await? {
        Err(message) => Ok(ResetPasswordOutcome::Invalid(message)),
        Ok(()) => Ok(ResetPasswordOutcome::Reset),
    }
}

pub enum DeleteUserOutcome {
    Deleted,
    NotFound,
    SelfDelete,
    LastOwner,
}

pub async fn delete_user(
    read: &SqlitePool,
    write: &SqlitePool,
    caller_id: Option<&str>,
    target_id: &str,
) -> Result<DeleteUserOutcome, AppError> {
    let Some(target) = users::find_by_id(read, target_id).await? else {
        return Ok(DeleteUserOutcome::NotFound);
    };

    if caller_id.map(|id| id == target.id).unwrap_or(false) {
        return Ok(DeleteUserOutcome::SelfDelete);
    }

    if target.role == "owner" && users::count_owners(read).await? <= 1 {
        return Ok(DeleteUserOutcome::LastOwner);
    }

    users::delete_user(write, &target.id).await?;
    Ok(DeleteUserOutcome::Deleted)
}

/// Fallback for callers without a resolved user id (for example a router
/// integration key): attribute invites to the earliest active owner.
pub async fn primary_owner_id(read: &SqlitePool) -> Result<Option<String>, AppError> {
    let id = users::first_active_owner_id(read).await?;
    Ok(id)
}

// ---------------------------------------------------------------------------
// Invite codes
// ---------------------------------------------------------------------------

pub fn hash_invite_code(code: &str) -> String {
    hex::encode(Sha256::digest(code.trim().as_bytes()))
}

pub async fn create_invite(
    write: &SqlitePool,
    created_by: &str,
    role: &str,
    expires_in_hours: i64,
) -> Result<(String, Invite), AppError> {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    let code = URL_SAFE_NO_PAD.encode(bytes);

    let invite = Invite {
        id: format!("inv_{}", uuid::Uuid::new_v4()),
        code_hash: hash_invite_code(&code),
        role: role.to_string(),
        created_by: created_by.to_string(),
        expires_at: now_ms() + expires_in_hours.max(1) * 60 * 60 * 1000,
        used_by: None,
        used_at: None,
        created_at: now_ms(),
    };
    users::insert_invite(write, &invite).await?;
    Ok((code, invite))
}

pub async fn serialize_invite(read: &SqlitePool, invite: &Invite) -> Result<InviteView, AppError> {
    let created_by_name = users::find_by_id(read, &invite.created_by)
        .await?
        .map(|user| user.username);
    let used_by_name = match &invite.used_by {
        Some(id) => users::find_by_id(read, id).await?.map(|user| user.username),
        None => None,
    };
    let status = if invite.used_at.is_some() {
        "used"
    } else if invite.expires_at <= now_ms() {
        "expired"
    } else {
        "active"
    };

    Ok(InviteView {
        id: invite.id.clone(),
        role: invite.role.clone(),
        created_by: invite.created_by.clone(),
        created_by_name,
        expires_at: invite.expires_at,
        used_by: invite.used_by.clone(),
        used_by_name,
        used_at: invite.used_at,
        created_at: invite.created_at,
        status,
    })
}

pub async fn list_invite_views(read: &SqlitePool) -> Result<Vec<InviteView>, AppError> {
    let invites = users::list_invites(read).await?;
    let mut views = Vec::with_capacity(invites.len());
    for invite in &invites {
        views.push(serialize_invite(read, invite).await?);
    }
    Ok(views)
}

pub struct CreatedInvite {
    pub code: String,
    pub invite: InviteView,
}

pub enum CreateInviteOutcome {
    Created(Box<CreatedInvite>),
    InvalidRole,
}

pub async fn create_invite_with_view(
    read: &SqlitePool,
    write: &SqlitePool,
    created_by: &str,
    role: Option<&str>,
    expires_in_hours: Option<i64>,
) -> Result<CreateInviteOutcome, AppError> {
    let role = role.unwrap_or("admin");
    if role != "owner" && role != "admin" {
        return Ok(CreateInviteOutcome::InvalidRole);
    }
    let hours = expires_in_hours.unwrap_or(48).clamp(1, 720);

    let (code, invite) = create_invite(write, created_by, role, hours).await?;
    let view = serialize_invite(read, &invite).await?;
    Ok(CreateInviteOutcome::Created(Box::new(CreatedInvite {
        code,
        invite: view,
    })))
}

pub async fn get_valid_invite(read: &SqlitePool, code: &str) -> Result<Option<Invite>, AppError> {
    if code.trim().is_empty() {
        return Ok(None);
    }
    let invite = users::find_invite_by_code_hash(read, &hash_invite_code(code)).await?;
    let Some(invite) = invite else {
        return Ok(None);
    };
    if invite.used_at.is_some() || invite.used_by.is_some() {
        return Ok(None);
    }
    if invite.expires_at <= now_ms() {
        return Ok(None);
    }
    Ok(Some(invite))
}

// ---------------------------------------------------------------------------
// Cloudflare Turnstile
// ---------------------------------------------------------------------------

pub struct TurnstileConfig {
    pub site_key: String,
    pub secret_key: String,
    pub enabled: bool,
}

#[derive(serde::Deserialize)]
struct TurnstileResponse {
    success: bool,
    #[serde(rename = "error-codes")]
    error_codes: Option<Vec<String>>,
}

pub async fn turnstile_config(read: &SqlitePool, config: &Config) -> TurnstileConfig {
    let mut site_key = config.turnstile_site_key.clone();
    let mut secret_key = config.turnstile_secret_key.clone();

    if let Ok(Some(value)) = sqlx::query_scalar::<_, String>(
        "SELECT value FROM settings WHERE key = 'turnstile_site_key'",
    )
    .fetch_optional(read)
    .await
    {
        if !value.is_empty() {
            site_key = value;
        }
    }
    if let Ok(Some(value)) = sqlx::query_scalar::<_, String>(
        "SELECT value FROM settings WHERE key = 'turnstile_secret_key'",
    )
    .fetch_optional(read)
    .await
    {
        if !value.is_empty() {
            secret_key = value;
        }
    }

    let site_key = site_key.trim().to_string();
    let secret_key = secret_key.trim().to_string();
    let enabled = !site_key.is_empty() && !secret_key.is_empty();
    TurnstileConfig {
        site_key,
        secret_key,
        enabled,
    }
}

pub async fn verify_turnstile(
    http: &reqwest::Client,
    config: &TurnstileConfig,
    token: &str,
    remote_ip: Option<&str>,
) -> Result<(), String> {
    if !config.enabled {
        return Ok(());
    }
    if token.trim().is_empty() {
        return Err("Cloudflare Turnstile verification is required".to_string());
    }

    let mut form = vec![
        ("secret", config.secret_key.clone()),
        ("response", token.trim().to_string()),
    ];
    if let Some(ip) = remote_ip {
        form.push(("remoteip", ip.to_string()));
    }

    let response = http
        .post("https://challenges.cloudflare.com/turnstile/v0/siteverify")
        .form(&form)
        .send()
        .await
        .map_err(|_| "Failed to connect to Cloudflare Turnstile service".to_string())?;

    let data: TurnstileResponse = response
        .json()
        .await
        .map_err(|_| "Failed to connect to Cloudflare Turnstile service".to_string())?;

    if data.success {
        return Ok(());
    }
    let codes = data.error_codes.unwrap_or_default();
    let detail = if codes.is_empty() {
        "invalid".to_string()
    } else {
        codes.join(", ")
    };
    Err(format!("Turnstile verification failed ({detail})"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn username_validation_matches_rules() {
        assert!(valid_username("owner"));
        assert!(valid_username("my_user.name-1"));
        assert!(!valid_username("ab"));
        assert!(!valid_username("UPPER"));
        assert!(!valid_username("has space"));
        assert!(!valid_username(&"a".repeat(33)));
    }

    #[test]
    fn invite_hash_is_sha256_hex() {
        let hash = hash_invite_code("  abc  ");
        assert_eq!(hash, hash_invite_code("abc"));
        assert_eq!(hash.len(), 64);
        assert!(hash.chars().all(|c| c.is_ascii_hexdigit()));
    }
}
