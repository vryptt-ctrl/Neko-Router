//! Key string generation and key management, shared by the HTTP routes and
//! the MCP tools. Ported from `src/routes/keys/helpers.ts` and
//! `src/routes/api-keys.ts`.

use std::collections::HashSet;

use rand::Rng;
use serde::Deserialize;
use serde_json::Value;
use sqlx::SqlitePool;

use crate::error::AppError;
use crate::features::keys::repo as key_repo;
use crate::platform::db::models::{ApiKey, ClientKey};
use crate::platform::db::Databases;
use crate::platform::util::now_ms;

fn to_base36(mut value: u8) -> String {
    if value == 0 {
        return "0".to_string();
    }
    let mut digits = Vec::new();
    while value > 0 {
        digits.push(char::from_digit((value % 36) as u32, 36).unwrap_or('0'));
        value /= 36;
    }
    digits.into_iter().rev().collect()
}

/// Mirrors `Array.from(randomBytes).map(b => b.toString(36)).join("").slice(0, n)`.
fn random_base36(length: usize) -> String {
    let mut rng = rand::rng();
    let mut joined = String::new();
    while joined.len() < length {
        let byte: u8 = rng.random();
        joined.push_str(&to_base36(byte));
    }
    joined.chars().take(length).collect()
}

pub fn generate_key_string(custom: Option<&str>) -> String {
    if let Some(custom) = custom.map(str::trim).filter(|value| !value.is_empty()) {
        if custom.starts_with("sk-neko-") {
            return custom.to_string();
        }
        if let Some(rest) = custom.strip_prefix("sk-") {
            return format!("sk-neko-{rest}");
        }
        return format!("sk-neko-{custom}");
    }
    format!("sk-neko-{}", random_base36(28))
}

pub fn generate_api_key_string(custom: Option<&str>) -> String {
    if let Some(custom) = custom.map(str::trim).filter(|value| !value.is_empty()) {
        if custom.starts_with("nr-api-") {
            return custom.to_string();
        }
        return format!("nr-api-{custom}");
    }
    format!("nr-api-{}", random_base36(24))
}

pub async fn get_follow_upstream_ids(pool: &SqlitePool) -> Result<HashSet<String>, sqlx::Error> {
    let ids: Vec<String> =
        sqlx::query_scalar("SELECT id FROM upstream_keys WHERE follow_upstream = 1")
            .fetch_all(pool)
            .await?;
    let mut set: HashSet<String> = ids.into_iter().collect();
    set.insert("up_bandelbanget_follow".to_string());
    set.insert("bb".to_string());
    Ok(set)
}

/// Same display format as the `/api/keys` list (`head...tail`).
pub fn display_client_key(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    if chars.len() > 14 {
        let head: String = chars[..10].iter().collect();
        let tail: String = chars[chars.len() - 4..].iter().collect();
        format!("{head}...{tail}")
    } else {
        key.to_string()
    }
}

/// Same display format as the `/api/router-keys` list.
pub fn display_router_key(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    if chars.len() > 18 {
        let head: String = chars[..11].iter().collect();
        let tail: String = chars[chars.len() - 4..].iter().collect();
        format!("{head}...{tail}")
    } else {
        key.to_string()
    }
}

fn first_follow_id(follow_ids: &HashSet<String>) -> String {
    if follow_ids.contains("up_bandelbanget_follow") {
        return "up_bandelbanget_follow".to_string();
    }
    let mut ids: Vec<&String> = follow_ids.iter().collect();
    ids.sort();
    ids.first()
        .map(|id| (*id).clone())
        .unwrap_or_else(|| "up_bandelbanget_follow".to_string())
}

// ---------------------------------------------------------------------------
// Client (secret) keys. Shared by `/api/keys` and the MCP key tools.
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateClientKeyInput {
    pub name: String,
    pub api_key_id: Option<String>,
    pub custom_key: Option<String>,
    pub token_limit: Option<f64>,
    pub rate_limit: Option<f64>,
    pub allowed_providers: Option<Vec<String>>,
    pub round_robin_providers: Option<bool>,
    pub is_follow_upstream: Option<bool>,
}

#[derive(Debug, Clone)]
pub struct CreatedClientKey {
    pub row: ClientKey,
    pub api_key_name: String,
    pub allowed_providers: Vec<String>,
    pub round_robin: bool,
    pub is_follow: bool,
}

pub async fn create_client_key(
    databases: &Databases,
    input: CreateClientKeyInput,
) -> Result<CreatedClientKey, AppError> {
    let id = format!("ck_{}", uuid::Uuid::new_v4().simple());
    let follow_ids = get_follow_upstream_ids(&databases.read).await?;

    let mut allowed: Vec<String> = input
        .allowed_providers
        .clone()
        .unwrap_or_default()
        .into_iter()
        .filter(|provider| provider != "openai")
        .collect();
    let has_follow = allowed.iter().any(|provider| follow_ids.contains(provider));
    let is_follow = input.is_follow_upstream.unwrap_or(false) || has_follow;

    let key_string = if is_follow {
        // Exclusivity: pass-through cannot be mixed with normal providers.
        allowed.retain(|provider| follow_ids.contains(provider));
        if allowed.is_empty() {
            allowed = vec![first_follow_id(&follow_ids)];
        }

        match input
            .custom_key
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            Some(custom) => custom.to_string(),
            None => {
                let taken = key_repo::find_client_key_by_key(&databases.read, "bb-default")
                    .await?
                    .is_some();
                if taken {
                    format!("bb-default-{}", &id[3..8])
                } else {
                    "bb-default".to_string()
                }
            }
        }
    } else {
        allowed.retain(|provider| !follow_ids.contains(provider));
        generate_key_string(input.custom_key.as_deref())
    };

    if key_repo::find_client_key_by_key(&databases.read, &key_string)
        .await?
        .is_some()
    {
        return Err(AppError::bad_request("API Key already exists"));
    }

    let (assigned_api_key_id, parent_name) = match input.api_key_id.clone() {
        Some(api_key_id) => match key_repo::find_api_key(&databases.read, &api_key_id).await? {
            Some(parent) => (api_key_id, parent.name),
            None => {
                return Err(AppError::bad_request("Specified Router API Key not found"));
            }
        },
        None => match key_repo::first_api_key(&databases.read).await? {
            Some(parent) => (parent.id, parent.name),
            None => {
                let now = now_ms();
                let default_id = format!("ak_{}", uuid::Uuid::new_v4().simple());
                let api_key = ApiKey {
                    id: default_id.clone(),
                    name: "Default API Key".to_string(),
                    key: generate_api_key_string(None),
                    description: Some("Default Router Integration Key".to_string()),
                    is_active: 1,
                    created_at: now,
                    last_used_at: None,
                };
                key_repo::insert_api_key(&databases.write, &api_key).await?;
                (default_id, api_key.name)
            }
        },
    };

    let now = now_ms();
    let token_limit = input
        .token_limit
        .filter(|value| *value > 0.0)
        .map(|value| value.floor() as i64);
    let rate_limit = input.rate_limit.map(|value| value.floor() as i64);
    let round_robin = input.round_robin_providers != Some(false);

    let row = ClientKey {
        id,
        api_key_id: Some(assigned_api_key_id),
        name: input.name.trim().to_string(),
        key: key_string,
        is_active: 1,
        rate_limit,
        token_limit,
        used_tokens: 0,
        allowed_providers: serde_json::to_string(&allowed).unwrap_or_else(|_| "[]".to_string()),
        round_robin_providers: if round_robin { 1 } else { 0 },
        is_follow_upstream: if is_follow { 1 } else { 0 },
        created_at: now,
        last_used_at: None,
    };
    key_repo::insert_client_key(&databases.write, &row).await?;

    Ok(CreatedClientKey {
        row,
        api_key_name: parent_name,
        allowed_providers: allowed,
        round_robin,
        is_follow,
    })
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateClientKeyInput {
    pub name: Option<String>,
    pub api_key_id: Option<Value>,
    pub is_active: Option<bool>,
    pub token_limit: Option<Value>,
    pub rate_limit: Option<Value>,
    pub adjust_token_limit: Option<f64>,
    pub used_tokens: Option<f64>,
    pub adjust_tokens: Option<f64>,
    pub reset_used_tokens: Option<bool>,
    pub allowed_providers: Option<Vec<String>>,
    pub round_robin_providers: Option<bool>,
}

pub async fn get_client_key(databases: &Databases, id: &str) -> Result<ClientKey, AppError> {
    key_repo::find_client_key(&databases.read, id)
        .await?
        .ok_or_else(|| AppError::not_found("Key not found"))
}

pub async fn update_client_key(
    databases: &Databases,
    id: &str,
    input: UpdateClientKeyInput,
) -> Result<ClientKey, AppError> {
    let Some(mut row) = key_repo::find_client_key(&databases.read, id).await? else {
        return Err(AppError::not_found("Key not found"));
    };

    if let Some(name) = &input.name {
        row.name = name.trim().to_string();
    }

    if let Some(value) = &input.api_key_id {
        match value {
            Value::String(api_key_id) if !api_key_id.is_empty() => {
                if key_repo::find_api_key(&databases.read, api_key_id)
                    .await?
                    .is_none()
                {
                    return Err(AppError::bad_request("Parent Router API Key not found"));
                }
                row.api_key_id = Some(api_key_id.clone());
            }
            _ => row.api_key_id = None,
        }
    }

    if let Some(is_active) = input.is_active {
        row.is_active = if is_active { 1 } else { 0 };
    }

    let number = |value: &Value| value.as_f64();
    if let Some(value) = &input.rate_limit {
        row.rate_limit = match number(value) {
            Some(number) if number > 0.0 => Some(number.floor() as i64),
            _ => None,
        };
    }
    if let Some(value) = &input.token_limit {
        row.token_limit = match number(value) {
            Some(number) if number > 0.0 => Some(number.floor() as i64),
            _ => None,
        };
    }
    if let Some(delta) = input.adjust_token_limit {
        let next = row.token_limit.unwrap_or(0) as f64 + delta;
        row.token_limit = if next > 0.0 {
            Some(next.floor() as i64)
        } else {
            None
        };
    }
    if let Some(providers) = &input.allowed_providers {
        let follow_ids = get_follow_upstream_ids(&databases.read).await?;
        let mut next: Vec<String> = providers
            .iter()
            .filter(|provider| *provider != "openai")
            .cloned()
            .collect();
        let has_follow = next.iter().any(|provider| follow_ids.contains(provider));
        if has_follow {
            next.retain(|provider| follow_ids.contains(provider));
            row.is_follow_upstream = 1;
        } else {
            next.retain(|provider| !follow_ids.contains(provider));
            row.is_follow_upstream = 0;
        }
        row.allowed_providers = serde_json::to_string(&next).unwrap_or_else(|_| "[]".to_string());
    }
    if let Some(round_robin) = input.round_robin_providers {
        row.round_robin_providers = if round_robin { 1 } else { 0 };
    }

    if input.reset_used_tokens == Some(true) {
        row.used_tokens = 0;
    } else if let Some(used) = input.used_tokens {
        row.used_tokens = used.max(0.0).floor() as i64;
    } else if let Some(delta) = input.adjust_tokens {
        row.used_tokens = ((row.used_tokens as f64 + delta).max(0.0)).floor() as i64;
    }

    key_repo::update_client_key_row(&databases.write, &row).await?;

    key_repo::find_client_key(&databases.read, id)
        .await?
        .ok_or_else(|| AppError::internal("Key disappeared after update"))
}

pub async fn delete_client_key(databases: &Databases, id: &str) -> Result<(), AppError> {
    if key_repo::find_client_key(&databases.read, id)
        .await?
        .is_none()
    {
        return Err(AppError::not_found("Key not found"));
    }
    key_repo::delete_client_key(&databases.write, id).await?;
    Ok(())
}

#[derive(Debug, Clone)]
pub struct RotatedKey {
    pub key: String,
    pub display_key: String,
}

pub async fn rotate_client_key(
    databases: &Databases,
    id: &str,
    custom_key: Option<&str>,
) -> Result<RotatedKey, AppError> {
    let Some(mut row) = key_repo::find_client_key(&databases.read, id).await? else {
        return Err(AppError::not_found("Key not found"));
    };

    let new_key = generate_key_string(custom_key);
    if let Some(duplicate) = key_repo::find_client_key_by_key(&databases.read, &new_key).await? {
        if duplicate.id != id {
            return Err(AppError::bad_request("API Key string already exists"));
        }
    }

    row.key = new_key.clone();
    key_repo::update_client_key_row(&databases.write, &row).await?;

    Ok(RotatedKey {
        display_key: display_client_key(&new_key),
        key: new_key,
    })
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdjustQuotaInput {
    pub delta_token_limit: Option<f64>,
    pub set_token_limit: Option<Value>,
    pub delta_used_tokens: Option<f64>,
    pub set_used_tokens: Option<f64>,
    pub reset_used: Option<bool>,
    pub set_rate_limit: Option<Value>,
}

pub async fn adjust_client_key_quota(
    databases: &Databases,
    id: &str,
    input: AdjustQuotaInput,
) -> Result<ClientKey, AppError> {
    let Some(mut row) = key_repo::find_client_key(&databases.read, id).await? else {
        return Err(AppError::not_found("Key not found"));
    };

    if let Some(delta) = input.delta_token_limit {
        let next = row.token_limit.unwrap_or(0) as f64 + delta;
        row.token_limit = if next > 0.0 {
            Some(next.floor() as i64)
        } else {
            None
        };
    }
    if let Some(value) = &input.set_token_limit {
        row.token_limit = match value.as_f64() {
            Some(number) if number > 0.0 => Some(number.floor() as i64),
            _ => None,
        };
    }
    if let Some(delta) = input.delta_used_tokens {
        row.used_tokens = ((row.used_tokens as f64 + delta).max(0.0)).floor() as i64;
    }
    if let Some(used) = input.set_used_tokens {
        row.used_tokens = used.max(0.0).floor() as i64;
    }
    if input.reset_used == Some(true) {
        row.used_tokens = 0;
    }
    if let Some(value) = &input.set_rate_limit {
        row.rate_limit = match value.as_f64() {
            Some(number) if number > 0.0 => Some(number.floor() as i64),
            _ => None,
        };
    }

    key_repo::update_client_key_row(&databases.write, &row).await?;
    key_repo::find_client_key(&databases.read, id)
        .await?
        .ok_or_else(|| AppError::internal("Key disappeared after update"))
}

pub async fn reset_client_key_quota(databases: &Databases, id: &str) -> Result<(), AppError> {
    let Some(mut row) = key_repo::find_client_key(&databases.read, id).await? else {
        return Err(AppError::not_found("Key not found"));
    };
    row.used_tokens = 0;
    key_repo::update_client_key_row(&databases.write, &row).await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Router integration keys. Shared by `/api/router-keys` and the MCP tools.
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateRouterKeyInput {
    pub name: String,
    pub description: Option<String>,
    pub custom_key: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateRouterKeyInput {
    pub name: Option<String>,
    pub description: Option<Value>,
    pub is_active: Option<bool>,
}

pub async fn create_router_key(
    databases: &Databases,
    input: CreateRouterKeyInput,
) -> Result<ApiKey, AppError> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::bad_request("Name is required"));
    }

    let key_string = generate_api_key_string(input.custom_key.as_deref());
    if key_repo::find_api_key_by_key(&databases.read, &key_string)
        .await?
        .is_some()
    {
        return Err(AppError::bad_request("API Key already exists"));
    }

    let now = now_ms();
    let row = ApiKey {
        id: format!("ak_{}", uuid::Uuid::new_v4().simple()),
        name,
        key: key_string,
        description: input
            .description
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string),
        is_active: 1,
        created_at: now,
        last_used_at: None,
    };
    key_repo::insert_api_key(&databases.write, &row).await?;
    Ok(row)
}

pub async fn update_router_key(
    databases: &Databases,
    id: &str,
    input: UpdateRouterKeyInput,
) -> Result<ApiKey, AppError> {
    let Some(mut row) = key_repo::find_api_key(&databases.read, id).await? else {
        return Err(AppError::not_found("API Key not found"));
    };

    if let Some(name) = &input.name {
        row.name = name.trim().to_string();
    }
    if let Some(description) = &input.description {
        row.description = match description {
            Value::Null => None,
            Value::String(text) if text.trim().is_empty() => None,
            Value::String(text) => Some(text.trim().to_string()),
            other => Some(other.to_string()),
        };
    }
    if let Some(is_active) = input.is_active {
        row.is_active = if is_active { 1 } else { 0 };
    }

    key_repo::update_api_key_row(&databases.write, &row).await?;
    Ok(row)
}

pub async fn rotate_router_key(
    databases: &Databases,
    id: &str,
    custom_key: Option<&str>,
) -> Result<RotatedKey, AppError> {
    let Some(mut row) = key_repo::find_api_key(&databases.read, id).await? else {
        return Err(AppError::not_found("API Key not found"));
    };

    let new_key = generate_api_key_string(custom_key);
    if let Some(duplicate) = key_repo::find_api_key_by_key(&databases.read, &new_key).await? {
        if duplicate.id != row.id {
            return Err(AppError::bad_request("API Key already exists"));
        }
    }

    row.key = new_key.clone();
    key_repo::update_api_key_row(&databases.write, &row).await?;

    Ok(RotatedKey {
        display_key: display_router_key(&new_key),
        key: new_key,
    })
}

pub async fn delete_router_key(databases: &Databases, id: &str) -> Result<(), AppError> {
    if key_repo::find_api_key(&databases.read, id).await?.is_none() {
        return Err(AppError::not_found("API Key not found"));
    }
    key_repo::unlink_client_keys(&databases.write, id).await?;
    key_repo::delete_api_key(&databases.write, id).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_prefixes_are_normalized() {
        assert_eq!(generate_key_string(Some("abc")), "sk-neko-abc");
        assert_eq!(generate_key_string(Some("sk-abc")), "sk-neko-abc");
        assert_eq!(generate_key_string(Some("sk-neko-abc")), "sk-neko-abc");
        assert_eq!(generate_api_key_string(Some("abc")), "nr-api-abc");
        assert_eq!(generate_api_key_string(Some("nr-api-abc")), "nr-api-abc");
    }

    #[test]
    fn generated_keys_have_expected_shape() {
        let key = generate_key_string(None);
        assert!(key.starts_with("sk-neko-"));
        assert_eq!(key.len(), "sk-neko-".len() + 28);

        let key = generate_api_key_string(None);
        assert!(key.starts_with("nr-api-"));
        assert_eq!(key.len(), "nr-api-".len() + 24);
    }
}
