//! `/api/users`, ported from `src/routes/users.ts`.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::json;

use crate::error::AppError;
use crate::features::auth::service as auth_service;
use crate::platform::db::models::PublicUser;
use crate::platform::db::repo::users;
use crate::platform::security::guards::{self, AuthContext};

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

    let caller_id = auth.user.as_ref().map(|user| user.id.as_str());
    match auth_service::update_user(
        &state.db.read,
        &state.db.write,
        caller_id,
        &id,
        body.role.as_deref(),
        body.is_active,
    )
    .await?
    {
        auth_service::UpdateUserOutcome::Updated(user) => {
            Ok(HttpResponse::Ok().json(json!({ "success": true, "user": user })))
        }
        auth_service::UpdateUserOutcome::NotFound => {
            Ok(HttpResponse::NotFound()
                .json(json!({ "success": false, "message": "User not found" })))
        }
        auth_service::UpdateUserOutcome::SelfTarget => Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "message": "You cannot change your own role or active status",
        }))),
        auth_service::UpdateUserOutcome::InvalidRole => {
            Ok(HttpResponse::BadRequest()
                .json(json!({ "success": false, "message": "Invalid role" })))
        }
        auth_service::UpdateUserOutcome::LastOwner => Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "message": "The last active owner cannot be demoted or deactivated",
        }))),
    }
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

    match auth_service::reset_user_password(
        &state.db.read,
        &state.db.write,
        &id,
        &body.new_password,
    )
    .await?
    {
        auth_service::ResetPasswordOutcome::Reset => Ok(HttpResponse::Ok()
            .json(json!({ "success": true, "message": "Password reset successfully" }))),
        auth_service::ResetPasswordOutcome::NotFound => {
            Ok(HttpResponse::NotFound()
                .json(json!({ "success": false, "message": "User not found" })))
        }
        auth_service::ResetPasswordOutcome::Invalid(message) => {
            Ok(HttpResponse::BadRequest().json(json!({ "success": false, "message": message })))
        }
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

    let caller_id = auth.user.as_ref().map(|user| user.id.as_str());
    match auth_service::delete_user(&state.db.read, &state.db.write, caller_id, &id).await? {
        auth_service::DeleteUserOutcome::Deleted => {
            Ok(HttpResponse::Ok().json(json!({ "success": true })))
        }
        auth_service::DeleteUserOutcome::NotFound => {
            Ok(HttpResponse::NotFound()
                .json(json!({ "success": false, "message": "User not found" })))
        }
        auth_service::DeleteUserOutcome::SelfDelete => Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "message": "You cannot delete your own account",
        }))),
        auth_service::DeleteUserOutcome::LastOwner => Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "message": "The last active owner cannot be deleted",
        }))),
    }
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
