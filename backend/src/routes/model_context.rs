//! `/api/model-context-overrides`: per-model context-limit overrides.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::json;

use crate::auth::guards::{self, AuthContext};
use crate::error::AppError;
use crate::services::model_context::{self as service, UpsertInput, WriteOutcome};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpsertBody {
    pattern: String,
    context_window: i64,
    max_output_tokens: Option<i64>,
}

#[derive(Deserialize)]
struct DeleteQuery {
    pattern: String,
}

async fn list(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to model context overrides")?;
    let state = guards::state(&req)?;
    let overrides = service::list(&state.db).await?;
    Ok(HttpResponse::Ok().json(json!({ "overrides": overrides })))
}

async fn upsert(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<UpsertBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to model context overrides")?;
    let state = guards::state(&req)?;

    let outcome = service::upsert(
        &state.db,
        UpsertInput {
            pattern: body.pattern.clone(),
            context_window: body.context_window,
            max_output_tokens: body.max_output_tokens,
        },
    )
    .await?;

    Ok(match outcome {
        WriteOutcome::Success(row) => {
            HttpResponse::Ok().json(json!({ "success": true, "override": row }))
        }
        WriteOutcome::Invalid(error) => {
            HttpResponse::BadRequest().json(json!({ "success": false, "error": error }))
        }
        WriteOutcome::NotFound => HttpResponse::NotFound().json(json!({
            "success": false,
            "error": "Override not found",
        })),
    })
}

async fn delete(
    req: HttpRequest,
    auth: AuthContext,
    query: web::Query<DeleteQuery>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to model context overrides")?;
    let state = guards::state(&req)?;

    if service::delete(&state.db, &query.pattern).await? {
        Ok(HttpResponse::Ok().json(json!({ "success": true })))
    } else {
        Ok(HttpResponse::NotFound().json(json!({
            "success": false,
            "error": "Override not found",
        })))
    }
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/api/model-context-overrides")
            .route("", web::get().to(list))
            .route("", web::put().to(upsert))
            .route("", web::delete().to(delete)),
    );
}
