//! `/api/router-keys`, ported from `src/routes/api-keys.ts`.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::auth::guards::{self, AuthContext};
use crate::db::models::ApiKey;
use crate::db::repo::keys;
use crate::error::AppError;
use crate::services::keys::generate_api_key_string;
use crate::util::now_ms;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateRouterKeyBody {
    name: String,
    description: Option<String>,
    custom_key: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PatchRouterKeyBody {
    name: Option<String>,
    description: Option<Value>,
    is_active: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RotateRouterKeyBody {
    custom_key: Option<String>,
}

#[derive(Deserialize)]
struct IdsBody {
    ids: Vec<String>,
}

fn display_key(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    if chars.len() > 18 {
        let head: String = chars[..11].iter().collect();
        let tail: String = chars[chars.len() - 4..].iter().collect();
        format!("{head}...{tail}")
    } else {
        key.to_string()
    }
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
                "displayKey": display_key(&row.key),
            })
        })
        .collect();

    Ok(HttpResponse::Ok().json(json!({ "keys": items })))
}

async fn create(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<CreateRouterKeyBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to router integration API keys")?;
    let state = guards::state(&req)?;

    let name = body.name.trim().to_string();
    if name.is_empty() {
        return Ok(HttpResponse::BadRequest().json(json!({ "error": "Name is required" })));
    }

    let key_string = generate_api_key_string(body.custom_key.as_deref());
    if keys::find_api_key_by_key(&state.db.read, &key_string)
        .await?
        .is_some()
    {
        return Ok(HttpResponse::BadRequest().json(json!({ "error": "API Key already exists" })));
    }

    let now = now_ms();
    let row = ApiKey {
        id: format!("ak_{}", uuid::Uuid::new_v4().simple()),
        name: name.clone(),
        key: key_string.clone(),
        description: body
            .description
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string),
        is_active: 1,
        created_at: now,
        last_used_at: None,
    };
    keys::insert_api_key(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "key": {
            "id": row.id,
            "name": name,
            "key": key_string,
            "description": row.description,
            "isActive": true,
            "secretKeysCount": 0,
            "createdAt": now,
            "lastUsedAt": null,
        },
    })))
}

async fn patch(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<PatchRouterKeyBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to router integration API keys")?;
    let state = guards::state(&req)?;

    let Some(mut row) = keys::find_api_key(&state.db.read, &path.into_inner()).await? else {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "API Key not found" })));
    };

    if let Some(name) = &body.name {
        row.name = name.trim().to_string();
    }
    if let Some(description) = &body.description {
        row.description = match description {
            Value::Null => None,
            Value::String(text) if text.trim().is_empty() => None,
            Value::String(text) => Some(text.trim().to_string()),
            other => Some(other.to_string()),
        };
    }
    if let Some(is_active) = body.is_active {
        row.is_active = if is_active { 1 } else { 0 };
    }

    keys::update_api_key_row(&state.db.write, &row).await?;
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

    let Some(mut row) = keys::find_api_key(&state.db.read, &path.into_inner()).await? else {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "API Key not found" })));
    };

    let custom_key = body.as_ref().and_then(|body| body.custom_key.as_deref());
    let new_key = generate_api_key_string(custom_key);

    if let Some(duplicate) = keys::find_api_key_by_key(&state.db.read, &new_key).await? {
        if duplicate.id != row.id {
            return Ok(
                HttpResponse::BadRequest().json(json!({ "error": "API Key already exists" }))
            );
        }
    }

    row.key = new_key.clone();
    keys::update_api_key_row(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "message": "Router API key rotated successfully",
        "key": new_key,
        "displayKey": display_key(&new_key),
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

    if keys::find_api_key(&state.db.read, &id).await?.is_none() {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "API Key not found" })));
    }

    keys::unlink_client_keys(&state.db.write, &id).await?;
    keys::delete_api_key(&state.db.write, &id).await?;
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
