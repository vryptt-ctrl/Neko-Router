//! `/api/invites`, ported from `src/routes/invites.ts`.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::json;

use crate::auth::guards::{self, AuthContext};
use crate::db::models::{Invite, InviteView};
use crate::db::repo::users;
use crate::error::AppError;
use crate::services::auth as auth_service;
use crate::state::AppState;
use crate::util::now_ms;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateInviteBody {
    role: Option<String>,
    expires_in_hours: Option<i64>,
}

async fn serialize_invite(state: &AppState, invite: &Invite) -> Result<InviteView, AppError> {
    let created_by_name = users::find_by_id(&state.db.read, &invite.created_by)
        .await?
        .map(|user| user.username);
    let used_by_name = match &invite.used_by {
        Some(id) => users::find_by_id(&state.db.read, id)
            .await?
            .map(|user| user.username),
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

async fn list(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_owner()?;
    let state = guards::state(&req)?;

    let invites = users::list_invites(&state.db.read).await?;
    let mut views = Vec::with_capacity(invites.len());
    for invite in invites {
        views.push(serialize_invite(&state, &invite).await?);
    }

    Ok(HttpResponse::Ok().json(json!({ "success": true, "invites": views })))
}

async fn create(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<CreateInviteBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_owner()?;
    let state = guards::state(&req)?;

    let Some(current) = auth.user.as_ref() else {
        return Ok(HttpResponse::Unauthorized()
            .json(json!({ "success": false, "message": "Unauthorized" })));
    };

    let role = body.role.clone().unwrap_or_else(|| "admin".to_string());
    if role != "owner" && role != "admin" {
        return Ok(
            HttpResponse::BadRequest().json(json!({ "success": false, "message": "Invalid role" }))
        );
    }
    let hours = body.expires_in_hours.unwrap_or(48).clamp(1, 720);

    let (code, invite) =
        auth_service::create_invite(&state.db.write, &current.id, &role, hours).await?;
    let view = serialize_invite(&state, &invite).await?;

    Ok(HttpResponse::Ok().json(json!({ "success": true, "code": code, "invite": view })))
}

async fn revoke(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_owner()?;
    let state = guards::state(&req)?;
    users::revoke_invite(&state.db.write, &path.into_inner()).await?;
    Ok(HttpResponse::Ok().json(json!({ "success": true })))
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/api/invites")
            .route("", web::get().to(list))
            .route("", web::post().to(create))
            .route("/{id}", web::delete().to(revoke)),
    );
}
