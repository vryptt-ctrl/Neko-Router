//! `/api/keys`, ported from `src/routes/keys/crud.ts` and
//! `src/routes/keys/key-ops.ts`.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::keys::repo as keys;
use crate::features::keys::service::{
    adjust_client_key_quota, create_client_key, delete_client_key, display_client_key,
    get_follow_upstream_ids, reset_client_key_quota, rotate_client_key, update_client_key,
    AdjustQuotaInput, CreateClientKeyInput, CreatedClientKey, UpdateClientKeyInput,
};
use crate::platform::security::guards::{self, AuthContext};

fn parse_allowed(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw).unwrap_or_default()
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
                "displayKey": display_client_key(&row.key),
            })
        })
        .collect();

    Ok(HttpResponse::Ok().json(json!({ "keys": items })))
}

async fn create(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<CreateClientKeyInput>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to Secret Keys")?;
    let state = guards::state(&req)?;

    let CreatedClientKey {
        row,
        api_key_name,
        allowed_providers,
        round_robin,
        is_follow,
    } = create_client_key(&state.db, body.into_inner()).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "key": {
            "id": row.id,
            "apiKeyId": row.api_key_id,
            "apiKeyName": api_key_name,
            "name": row.name,
            "key": row.key,
            "isActive": 1,
            "rateLimit": row.rate_limit,
            "tokenLimit": row.token_limit,
            "usedTokens": 0,
            "allowedProviders": allowed_providers,
            "roundRobinProviders": round_robin,
            "isFollowUpstream": is_follow,
            "createdAt": row.created_at,
        },
    })))
}

async fn patch(
    req: HttpRequest,
    auth: AuthContext,
    path: web::Path<String>,
    body: web::Json<UpdateClientKeyInput>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to Secret Keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let updated = update_client_key(&state.db, &id, body.into_inner()).await?;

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

    delete_client_key(&state.db, &id).await?;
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

    let custom = body.as_ref().and_then(|body| body.custom_key.as_deref());
    let rotated = rotate_client_key(&state.db, &id, custom).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "message": "Secret key rotated successfully",
        "key": rotated.key,
        "displayKey": rotated.display_key,
    })))
}

async fn adjust_quota(
    req: HttpRequest,
    auth: AuthContext,
    path: web::Path<String>,
    body: web::Json<AdjustQuotaInput>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to Secret Keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let updated = adjust_client_key_quota(&state.db, &id, body.into_inner()).await?;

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

    reset_client_key_quota(&state.db, &id).await?;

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
