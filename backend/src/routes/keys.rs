//! `/api/keys`, ported from `src/routes/keys/crud.ts` and
//! `src/routes/keys/key-ops.ts`.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::auth::guards::{self, AuthContext};
use crate::db::models::ClientKey;
use crate::db::repo::keys;
use crate::error::AppError;
use crate::services::keys::{
    generate_api_key_string, generate_key_string, get_follow_upstream_ids,
};
use crate::util::now_ms;

fn display_key(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    if chars.len() > 14 {
        let head: String = chars[..10].iter().collect();
        let tail: String = chars[chars.len() - 4..].iter().collect();
        format!("{head}...{tail}")
    } else {
        key.to_string()
    }
}

fn parse_allowed(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw).unwrap_or_default()
}

fn first_follow_id(follow_ids: &std::collections::HashSet<String>) -> String {
    if follow_ids.contains("up_bandelbanget_follow") {
        return "up_bandelbanget_follow".to_string();
    }
    let mut ids: Vec<&String> = follow_ids.iter().collect();
    ids.sort();
    ids.first()
        .map(|id| (*id).clone())
        .unwrap_or_else(|| "up_bandelbanget_follow".to_string())
}

async fn list(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to Secret Keys")?;
    let state = guards::state(&req)?;

    let rows = keys::list_client_keys(&state.db.read).await?;
    let items: Vec<Value> = rows
        .into_iter()
        .map(|row| {
            let allowed: Vec<String> = serde_json::from_str::<Vec<String>>(&row.allowed_providers)
                .unwrap_or_default()
                .into_iter()
                .filter(|provider| provider != "openai")
                .collect();

            json!({
                "id": row.id,
                "apiKeyId": row.api_key_id,
                "apiKeyName": row.api_key_name.unwrap_or_else(|| "Unassigned".to_string()),
                "name": row.name,
                "key": row.key,
                "isActive": row.is_active,
                "rateLimit": row.rate_limit,
                "tokenLimit": row.token_limit,
                "usedTokens": row.used_tokens,
                "allowedProviders": allowed,
                "roundRobinProviders": row.round_robin_providers != 0,
                "isFollowUpstream": row.is_follow_upstream != 0,
                "createdAt": row.created_at,
                "lastUsedAt": row.last_used_at,
                "totalRequests": row.total_requests,
                "totalTokens": row.total_tokens,
                "displayKey": display_key(&row.key),
            })
        })
        .collect();

    Ok(HttpResponse::Ok().json(json!({ "keys": items })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateKeyBody {
    name: String,
    api_key_id: Option<String>,
    custom_key: Option<String>,
    token_limit: Option<f64>,
    rate_limit: Option<f64>,
    allowed_providers: Option<Vec<String>>,
    round_robin_providers: Option<bool>,
    is_follow_upstream: Option<bool>,
}

async fn create(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<CreateKeyBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to Secret Keys")?;
    let state = guards::state(&req)?;

    let id = format!("ck_{}", uuid::Uuid::new_v4().simple());
    let follow_ids = get_follow_upstream_ids(&state.db.read).await?;

    let mut allowed: Vec<String> = body
        .allowed_providers
        .clone()
        .unwrap_or_default()
        .into_iter()
        .filter(|provider| provider != "openai")
        .collect();
    let has_follow = allowed.iter().any(|provider| follow_ids.contains(provider));
    let is_follow = body.is_follow_upstream.unwrap_or(false) || has_follow;

    let key_string = if is_follow {
        // Exclusivity: pass-through cannot be mixed with normal providers.
        allowed.retain(|provider| follow_ids.contains(provider));
        if allowed.is_empty() {
            allowed = vec![first_follow_id(&follow_ids)];
        }

        match body
            .custom_key
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            Some(custom) => custom.to_string(),
            None => {
                let taken = keys::find_client_key_by_key(&state.db.read, "bb-default")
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
        generate_key_string(body.custom_key.as_deref())
    };

    if keys::find_client_key_by_key(&state.db.read, &key_string)
        .await?
        .is_some()
    {
        return Ok(HttpResponse::BadRequest().json(json!({ "error": "API Key already exists" })));
    }

    let (assigned_api_key_id, parent_name) = match body.api_key_id.clone() {
        Some(api_key_id) => match keys::find_api_key(&state.db.read, &api_key_id).await? {
            Some(parent) => (api_key_id, parent.name),
            None => {
                return Ok(HttpResponse::BadRequest()
                    .json(json!({ "error": "Specified Router API Key not found" })))
            }
        },
        None => match keys::first_api_key(&state.db.read).await? {
            Some(parent) => (parent.id, parent.name),
            None => {
                let now = now_ms();
                let default_id = format!("ak_{}", uuid::Uuid::new_v4().simple());
                let api_key = crate::db::models::ApiKey {
                    id: default_id.clone(),
                    name: "Default API Key".to_string(),
                    key: generate_api_key_string(None),
                    description: Some("Default Router Integration Key".to_string()),
                    is_active: 1,
                    created_at: now,
                    last_used_at: None,
                };
                keys::insert_api_key(&state.db.write, &api_key).await?;
                (default_id, api_key.name)
            }
        },
    };

    let now = now_ms();
    let token_limit = body
        .token_limit
        .filter(|value| *value > 0.0)
        .map(|value| value.floor() as i64);
    let rate_limit = body.rate_limit.map(|value| value.floor() as i64);
    let round_robin = body.round_robin_providers != Some(false);

    let row = ClientKey {
        id: id.clone(),
        api_key_id: Some(assigned_api_key_id.clone()),
        name: body.name.trim().to_string(),
        key: key_string.clone(),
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
    keys::insert_client_key(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "key": {
            "id": id,
            "apiKeyId": assigned_api_key_id,
            "apiKeyName": parent_name,
            "name": row.name,
            "key": key_string,
            "isActive": 1,
            "rateLimit": row.rate_limit,
            "tokenLimit": row.token_limit,
            "usedTokens": 0,
            "allowedProviders": allowed,
            "roundRobinProviders": round_robin,
            "isFollowUpstream": is_follow,
            "createdAt": now,
        },
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PatchKeyBody {
    name: Option<String>,
    api_key_id: Option<Value>,
    is_active: Option<bool>,
    token_limit: Option<Value>,
    rate_limit: Option<Value>,
    adjust_token_limit: Option<f64>,
    used_tokens: Option<f64>,
    adjust_tokens: Option<f64>,
    reset_used_tokens: Option<bool>,
    allowed_providers: Option<Vec<String>>,
    round_robin_providers: Option<bool>,
}

async fn patch(
    req: HttpRequest,
    auth: AuthContext,
    path: web::Path<String>,
    body: web::Json<PatchKeyBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to Secret Keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(mut row) = keys::find_client_key(&state.db.read, &id).await? else {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "Key not found" })));
    };

    if let Some(name) = &body.name {
        row.name = name.trim().to_string();
    }

    if let Some(value) = &body.api_key_id {
        match value {
            Value::String(api_key_id) if !api_key_id.is_empty() => {
                if keys::find_api_key(&state.db.read, api_key_id)
                    .await?
                    .is_none()
                {
                    return Ok(HttpResponse::BadRequest()
                        .json(json!({ "error": "Parent Router API Key not found" })));
                }
                row.api_key_id = Some(api_key_id.clone());
            }
            _ => row.api_key_id = None,
        }
    }

    if let Some(is_active) = body.is_active {
        row.is_active = if is_active { 1 } else { 0 };
    }

    let number = |value: &Value| value.as_f64();
    if let Some(value) = &body.rate_limit {
        row.rate_limit = match number(value) {
            Some(number) if number > 0.0 => Some(number.floor() as i64),
            _ => None,
        };
    }
    if let Some(value) = &body.token_limit {
        row.token_limit = match number(value) {
            Some(number) if number > 0.0 => Some(number.floor() as i64),
            _ => None,
        };
    }
    if let Some(delta) = body.adjust_token_limit {
        let next = row.token_limit.unwrap_or(0) as f64 + delta;
        row.token_limit = if next > 0.0 {
            Some(next.floor() as i64)
        } else {
            None
        };
    }
    if let Some(providers) = &body.allowed_providers {
        let follow_ids = get_follow_upstream_ids(&state.db.read).await?;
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
    if let Some(round_robin) = body.round_robin_providers {
        row.round_robin_providers = if round_robin { 1 } else { 0 };
    }

    if body.reset_used_tokens == Some(true) {
        row.used_tokens = 0;
    } else if let Some(used) = body.used_tokens {
        row.used_tokens = used.max(0.0).floor() as i64;
    } else if let Some(delta) = body.adjust_tokens {
        row.used_tokens = ((row.used_tokens as f64 + delta).max(0.0)).floor() as i64;
    }

    keys::update_client_key_row(&state.db.write, &row).await?;

    let updated = keys::find_client_key(&state.db.read, &id)
        .await?
        .ok_or_else(|| AppError::internal("Key disappeared after update"))?;

    Ok(HttpResponse::Ok().json(json!({ "success": true, "key": updated })))
}

async fn delete(
    req: HttpRequest,
    auth: AuthContext,
    path: web::Path<String>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to Secret Keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    if keys::find_client_key(&state.db.read, &id).await?.is_none() {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "Key not found" })));
    }

    keys::delete_client_key(&state.db.write, &id).await?;
    Ok(HttpResponse::Ok().json(json!({ "success": true })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RotateKeyBody {
    custom_key: Option<String>,
}

async fn rotate(
    req: HttpRequest,
    auth: AuthContext,
    path: web::Path<String>,
    body: Option<web::Json<RotateKeyBody>>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to Secret Keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(mut row) = keys::find_client_key(&state.db.read, &id).await? else {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "Key not found" })));
    };

    let custom = body.as_ref().and_then(|body| body.custom_key.as_deref());
    let new_key = generate_key_string(custom);

    if let Some(duplicate) = keys::find_client_key_by_key(&state.db.read, &new_key).await? {
        if duplicate.id != id {
            return Ok(HttpResponse::BadRequest()
                .json(json!({ "error": "API Key string already exists" })));
        }
    }

    row.key = new_key.clone();
    keys::update_client_key_row(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "message": "Secret key rotated successfully",
        "key": new_key,
        "displayKey": display_key(&new_key),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdjustQuotaBody {
    delta_token_limit: Option<f64>,
    set_token_limit: Option<Value>,
    delta_used_tokens: Option<f64>,
    set_used_tokens: Option<f64>,
    reset_used: Option<bool>,
    set_rate_limit: Option<Value>,
}

async fn adjust_quota(
    req: HttpRequest,
    auth: AuthContext,
    path: web::Path<String>,
    body: web::Json<AdjustQuotaBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to Secret Keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(mut row) = keys::find_client_key(&state.db.read, &id).await? else {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "Key not found" })));
    };

    if let Some(delta) = body.delta_token_limit {
        let next = row.token_limit.unwrap_or(0) as f64 + delta;
        row.token_limit = if next > 0.0 {
            Some(next.floor() as i64)
        } else {
            None
        };
    }
    if let Some(value) = &body.set_token_limit {
        row.token_limit = match value.as_f64() {
            Some(number) if number > 0.0 => Some(number.floor() as i64),
            _ => None,
        };
    }
    if let Some(delta) = body.delta_used_tokens {
        row.used_tokens = ((row.used_tokens as f64 + delta).max(0.0)).floor() as i64;
    }
    if let Some(used) = body.set_used_tokens {
        row.used_tokens = used.max(0.0).floor() as i64;
    }
    if body.reset_used == Some(true) {
        row.used_tokens = 0;
    }
    if let Some(value) = &body.set_rate_limit {
        row.rate_limit = match value.as_f64() {
            Some(number) if number > 0.0 => Some(number.floor() as i64),
            _ => None,
        };
    }

    keys::update_client_key_row(&state.db.write, &row).await?;
    let updated = keys::find_client_key(&state.db.read, &id)
        .await?
        .ok_or_else(|| AppError::internal("Key disappeared after update"))?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "message": "Key quota and limits updated successfully",
        "key": updated,
    })))
}

async fn reset_quota(
    req: HttpRequest,
    auth: AuthContext,
    path: web::Path<String>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to Secret Keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(mut row) = keys::find_client_key(&state.db.read, &id).await? else {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "Key not found" })));
    };

    row.used_tokens = 0;
    keys::update_client_key_row(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "message": "Token quota usage reset to 0",
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ToggleProviderBody {
    provider_id: String,
    allowed: Option<bool>,
}

async fn toggle_provider(
    req: HttpRequest,
    auth: AuthContext,
    path: web::Path<String>,
    body: web::Json<ToggleProviderBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to Secret Keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(mut row) = keys::find_client_key(&state.db.read, &id).await? else {
        return Ok(
            HttpResponse::NotFound().json(json!({ "success": false, "error": "Key not found" }))
        );
    };

    let follow_ids = get_follow_upstream_ids(&state.db.read).await?;
    let current_allowed: Vec<String> = parse_allowed(&row.allowed_providers)
        .into_iter()
        .filter(|provider| provider != "openai")
        .collect();

    let provider_id = &body.provider_id;
    let is_target_follow = follow_ids.contains(provider_id);
    let will_allow = body
        .allowed
        .unwrap_or(!current_allowed.contains(provider_id));

    let updated_allowed: Vec<String> = if will_allow {
        if is_target_follow {
            vec![provider_id.clone()]
        } else {
            let mut non_follow: Vec<String> = current_allowed
                .iter()
                .filter(|provider| !follow_ids.contains(*provider))
                .cloned()
                .collect();
            if !non_follow.contains(provider_id) {
                non_follow.push(provider_id.clone());
            }
            non_follow
        }
    } else {
        current_allowed
            .into_iter()
            .filter(|provider| provider != provider_id)
            .collect()
    };

    let has_follow = updated_allowed
        .iter()
        .any(|provider| follow_ids.contains(provider));
    row.allowed_providers =
        serde_json::to_string(&updated_allowed).unwrap_or_else(|_| "[]".to_string());
    row.is_follow_upstream = if has_follow { 1 } else { 0 };
    keys::update_client_key_row(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "allowedProviders": updated_allowed,
    })))
}

#[derive(Deserialize)]
struct IdsBody {
    ids: Vec<String>,
}

async fn batch_delete(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<IdsBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to Secret Keys")?;
    let state = guards::state(&req)?;

    if body.ids.is_empty() {
        return Ok(HttpResponse::BadRequest().json(json!({ "error": "No key IDs provided" })));
    }

    for id in &body.ids {
        keys::delete_client_key(&state.db.write, id).await?;
    }

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "deletedCount": body.ids.len(),
    })))
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/api/keys")
            .route("", web::get().to(list))
            .route("", web::post().to(create))
            .route("/batch-delete", web::post().to(batch_delete))
            .route("/{id}", web::patch().to(patch))
            .route("/{id}", web::delete().to(delete))
            .route("/{id}/rotate", web::post().to(rotate))
            .route("/{id}/regenerate", web::post().to(rotate))
            .route("/{id}/adjust-quota", web::post().to(adjust_quota))
            .route("/{id}/reset-quota", web::post().to(reset_quota))
            .route("/{id}/toggle-provider", web::post().to(toggle_provider)),
    );
}
