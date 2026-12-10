//! `/api/users`, ported from `src/routes/users.ts`.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::json;

use crate::auth::guards::{self, AuthContext};
use crate::db::models::PublicUser;
use crate::db::repo::users;
use crate::error::AppError;
use crate::services::auth as auth_service;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateUserBody {
    role: Option<String>,
    is_active: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ResetPasswordBody {
    new_password: String,
}

async fn list(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_owner()?;
    let state = guards::state(&req)?;
    let list = users::list_users(&state.db.read).await?;
    let users: Vec<PublicUser> = list.iter().map(PublicUser::from).collect();
    Ok(HttpResponse::Ok().json(json!({ "success": true, "users": users })))
}

async fn update(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<UpdateUserBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_owner()?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(target) = users::find_by_id(&state.db.read, &id).await? else {
        return Ok(
            HttpResponse::NotFound().json(json!({ "success": false, "message": "User not found" }))
        );
    };

    if auth
        .user
        .as_ref()
        .map(|user| user.id == target.id)
        .unwrap_or(false)
    {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "message": "You cannot change your own role or active status",
        })));
    }

    if let Some(role) = &body.role {
        if role != "owner" && role != "admin" {
            return Ok(HttpResponse::BadRequest()
                .json(json!({ "success": false, "message": "Invalid role" })));
        }
    }

    let next_role = body.role.clone().unwrap_or_else(|| target.role.clone());
    let next_active = body.is_active.unwrap_or(target.is_active != 0);

    let loses_owner = target.role == "owner" && (next_role != "owner" || !next_active);
    if loses_owner && users::count_owners(&state.db.read).await? <= 1 {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "message": "The last active owner cannot be demoted or deactivated",
        })));
    }

    let invalidate =
        next_role != target.role || (if next_active { 1 } else { 0 }) != target.is_active;
    users::update_role_active(
        &state.db.write,
        &target.id,
        &next_role,
        if next_active { 1 } else { 0 },
        invalidate,
    )
    .await?;

    let updated = users::find_by_id(&state.db.read, &target.id)
        .await?
        .ok_or_else(|| AppError::internal("User disappeared after update"))?;
    Ok(HttpResponse::Ok().json(json!({ "success": true, "user": PublicUser::from(&updated) })))
}

async fn reset_password(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<ResetPasswordBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_owner()?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    if users::find_by_id(&state.db.read, &id).await?.is_none() {
        return Ok(
            HttpResponse::NotFound().json(json!({ "success": false, "message": "User not found" }))
        );
    }

    match auth_service::update_user_password(
        &state.db.read,
        &state.db.write,
        &id,
        &body.new_password,
    )
    .await?
    {
        Err(message) => {
            Ok(HttpResponse::BadRequest().json(json!({ "success": false, "message": message })))
        }
        Ok(()) => Ok(HttpResponse::Ok()
            .json(json!({ "success": true, "message": "Password reset successfully" }))),
    }
}

async fn delete(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_owner()?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(target) = users::find_by_id(&state.db.read, &id).await? else {
        return Ok(
            HttpResponse::NotFound().json(json!({ "success": false, "message": "User not found" }))
        );
    };

    if auth
        .user
        .as_ref()
        .map(|user| user.id == target.id)
        .unwrap_or(false)
    {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "message": "You cannot delete your own account",
        })));
    }

    if target.role == "owner" && users::count_owners(&state.db.read).await? <= 1 {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "message": "The last active owner cannot be deleted",
        })));
    }

    users::delete_user(&state.db.write, &target.id).await?;
    Ok(HttpResponse::Ok().json(json!({ "success": true })))
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/api/users")
            .route("", web::get().to(list))
            .route("/{id}", web::patch().to(update))
            .route("/{id}/reset-password", web::post().to(reset_password))
            .route("/{id}", web::delete().to(delete)),
    );
}
