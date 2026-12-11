//! `/api/model-aliases`, ported from `src/routes/model-aliases.ts`.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::models::aliases::{self as service, AliasWrite};
use crate::features::models::aliases_repo as repo;
use crate::platform::security::guards::{self, AuthContext};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpsertAliasBody {
    alias: String,
    target: String,
    description: Option<Value>,
    enabled: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateAliasBody {
    target: Option<String>,
    description: Option<Value>,
    enabled: Option<bool>,
}

fn parse_description(value: Option<Value>) -> Option<Option<String>> {
    match value {
        None => None,
        Some(Value::Null) => Some(None),
        Some(Value::String(text)) => Some(Some(text)),
        Some(other) => Some(Some(other.to_string())),
    }
}

async fn list(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to model aliases")?;
    let state = guards::state(&req)?;

    let rows = repo::list_aliases(&state.db.read).await?;
    let aliases: Vec<service::AliasView> = rows.iter().map(service::AliasView::from).collect();

    Ok(HttpResponse::Ok().json(json!({ "aliases": aliases })))
}

async fn upsert(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<UpsertAliasBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to model aliases")?;
    let state = guards::state(&req)?;

    let outcome = service::upsert(
        &state.db,
        service::UpsertInput {
            alias: body.alias.clone(),
            target: body.target.clone(),
            description: parse_description(body.description.clone()),
            enabled: body.enabled,
        },
    )
    .await?;

    Ok(match outcome {
        AliasWrite::Success(alias) => HttpResponse::Ok().json(json!({
            "success": true,
            "alias": alias,
        })),
        AliasWrite::NotFound => HttpResponse::NotFound().json(json!({
            "success": false,
            "error": "Alias not found",
        })),
        AliasWrite::Invalid(error) => HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": error,
        })),
    })
}

async fn update(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<UpdateAliasBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to model aliases")?;
    let state = guards::state(&req)?;

    let outcome = service::update(
        &state.db,
        &path.into_inner(),
        service::UpdateInput {
            target: body.target.clone(),
            description: parse_description(body.description.clone()),
            enabled: body.enabled,
        },
    )
    .await?;

    Ok(match outcome {
        AliasWrite::Success(alias) => HttpResponse::Ok().json(json!({
            "success": true,
            "alias": alias,
        })),
        AliasWrite::NotFound => HttpResponse::NotFound().json(json!({
            "success": false,
            "error": "Alias not found",
        })),
        AliasWrite::Invalid(error) => HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": error,
        })),
    })
}

async fn delete(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to model aliases")?;
    let state = guards::state(&req)?;

    if service::delete(&state.db, &path.into_inner()).await? {
        Ok(HttpResponse::Ok().json(json!({ "success": true })))
    } else {
        Ok(HttpResponse::NotFound().json(json!({ "success": false, "error": "Alias not found" })))
    }
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/api/model-aliases")
            .route("", web::get().to(list))
            .route("", web::post().to(upsert))
            .route("/{alias}", web::patch().to(update))
            .route("/{alias}", web::delete().to(delete)),
    );
}
