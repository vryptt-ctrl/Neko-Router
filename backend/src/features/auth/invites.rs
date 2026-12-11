//! `/api/invites`, ported from `src/routes/invites.ts`.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::json;

use crate::error::AppError;
use crate::features::auth::service as auth_service;
use crate::platform::db::repo::users;
use crate::platform::security::guards::{self, AuthContext};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateInviteBody {
    role: Option<String>,
    expires_in_hours: Option<i64>,
}

async fn list(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_owner()?;
    let state = guards::state(&req)?;

    let views = auth_service::list_invite_views(&state.db.read).await?;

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

    match auth_service::create_invite_with_view(
        &state.db.read,
        &state.db.write,
        &current.id,
        body.role.as_deref(),
        body.expires_in_hours,
    )
    .await?
    {
        auth_service::CreateInviteOutcome::Created(created) => {
            let created = *created;
            Ok(HttpResponse::Ok().json(json!({
                "success": true,
                "code": created.code,
                "invite": created.invite,
            })))
        }
        auth_service::CreateInviteOutcome::InvalidRole => {
            Ok(HttpResponse::BadRequest()
                .json(json!({ "success": false, "message": "Invalid role" })))
        }
    }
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
