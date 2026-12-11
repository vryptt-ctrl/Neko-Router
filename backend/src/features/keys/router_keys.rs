//! `/api/router-keys`, ported from `src/routes/api-keys.ts`.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::keys::repo as keys;
use crate::features::keys::service::{
    create_router_key, delete_router_key, display_router_key, rotate_router_key, update_router_key,
    CreateRouterKeyInput, UpdateRouterKeyInput,
};
use crate::platform::security::guards::{self, AuthContext};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RotateRouterKeyBody {
    custom_key: Option<String>,
}

#[derive(Deserialize)]
struct IdsBody {
    ids: Vec<String>,
}

async fn list(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to router integration API keys")?;
    let state = guards::state(&req)?;

    let rows = keys::list_router_keys(&state.db.read).await?;
    let items: Vec<Value> = rows
        .into_iter()
        .map(|row| {
            json!({
                "id": row.id,
                "name": row.name,
                "key": row.key,
                "description": row.description,
                "isActive": row.is_active == 1,
                "createdAt": row.created_at,
                "lastUsedAt": row.last_used_at,
                "secretKeysCount": row.secret_keys_count,
                "displayKey": display_router_key(&row.key),
            })
        })
        .collect();

    Ok(HttpResponse::Ok().json(json!({ "keys": items })))
}

async fn create(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<CreateRouterKeyInput>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to router integration API keys")?;
    let state = guards::state(&req)?;

    let row = create_router_key(&state.db, body.into_inner()).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "key": {
            "id": row.id,
            "name": row.name,
            "key": row.key,
            "description": row.description,
            "isActive": true,
            "secretKeysCount": 0,
            "createdAt": row.created_at,
            "lastUsedAt": null,
        },
    })))
}

async fn patch(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<UpdateRouterKeyInput>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to router integration API keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    update_router_key(&state.db, &id, body.into_inner()).await?;
    Ok(HttpResponse::Ok().json(json!({ "success": true })))
}

async fn toggle(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to router integration API keys")?;
    let state = guards::state(&req)?;

    let Some(mut row) = keys::find_api_key(&state.db.read, &path.into_inner()).await? else {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "API Key not found" })));
    };

    row.is_active = if row.is_active == 1 { 0 } else { 1 };
    keys::update_api_key_row(&state.db.write, &row).await?;
    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "isActive": row.is_active == 1,
    })))
}

async fn rotate(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: Option<web::Json<RotateRouterKeyBody>>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to router integration API keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let custom_key = body.as_ref().and_then(|body| body.custom_key.as_deref());
    let rotated = rotate_router_key(&state.db, &id, custom_key).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "message": "Router API key rotated successfully",
        "key": rotated.key,
        "displayKey": rotated.display_key,
    })))
}

async fn batch_delete(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<IdsBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to router integration API keys")?;
    let state = guards::state(&req)?;

    if body.ids.is_empty() {
        return Ok(HttpResponse::BadRequest().json(json!({ "error": "No key IDs provided" })));
    }

    for id in &body.ids {
        keys::unlink_client_keys(&state.db.write, id).await?;
        keys::delete_api_key(&state.db.write, id).await?;
    }

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "deletedCount": body.ids.len(),
    })))
}

async fn delete(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to router integration API keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    delete_router_key(&state.db, &id).await?;
    Ok(HttpResponse::Ok().json(json!({ "success": true })))
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/api/router-keys")
            .route("", web::get().to(list))
            .route("", web::post().to(create))
            .route("/batch-delete", web::post().to(batch_delete))
            .route("/{id}", web::patch().to(patch))
            .route("/{id}/toggle", web::patch().to(toggle))
            .route("/{id}/rotate", web::post().to(rotate))
            .route("/{id}/regenerate", web::post().to(rotate))
            .route("/{id}", web::delete().to(delete)),
    );
}
