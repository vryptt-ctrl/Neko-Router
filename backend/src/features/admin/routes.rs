//! `/api/admin/*` (read-only phase 1 subset: optimization settings and
//! runtime diagnostics).

use actix_multipart::Multipart;
use actix_web::http::header;
use actix_web::{web, HttpRequest, HttpResponse};
use futures_util::TryStreamExt;
use serde_json::json;

use crate::error::AppError;
use crate::features::admin::database_admin::{self, ImportError};
use crate::features::admin::optimizer;
use crate::platform::security::guards::{self, AuthContext};

async fn get_optimizations(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to admin management")?;
    let state = guards::state(&req)?;
    let settings = optimizer::get_settings(&state.db.read).await;
    Ok(HttpResponse::Ok().json(settings))
}

async fn update_optimizations(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<optimizer::OptimizationPatch>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to admin management")?;
    let state = guards::state(&req)?;
    let settings = optimizer::update_settings(&state.db.write, body.into_inner()).await?;
    Ok(HttpResponse::Ok().json(settings))
}

async fn clear_cache(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to admin management")?;
    let state = guards::state(&req)?;
    let cleared = optimizer::clear_response_cache(&state.db.write).await?;
    Ok(HttpResponse::Ok().json(json!({ "cleared": cleared })))
}

async fn clear_telemetry_errors(
    req: HttpRequest,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to admin management")?;
    let state = guards::state(&req)?;
    let deleted = crate::features::telemetry::service::delete_error_logs(&state.db.write).await?;
    Ok(HttpResponse::Ok().json(json!({ "success": true, "deleted": deleted })))
}

async fn db_export(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to admin management")?;
    let state = guards::state(&req)?;

    let bytes = database_admin::export_database(&state.db, &state.config.db_path).await?;
    let filename = format!(
        "neko-router-backup-{}.sqlite",
        crate::platform::util::now_ms()
    );

    Ok(HttpResponse::Ok()
        .content_type("application/x-sqlite3")
        .insert_header((
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"{filename}\""),
        ))
        .body(bytes))
}

async fn db_import(
    req: HttpRequest,
    auth: AuthContext,
    mut payload: Multipart,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to admin management")?;
    let state = guards::state(&req)?;

    let mut file_bytes: Option<Vec<u8>> = None;
    while let Some(mut field) = payload
        .try_next()
        .await
        .map_err(|error| AppError::bad_request(error.to_string()))?
    {
        let name = field
            .content_disposition()
            .and_then(|disposition| disposition.get_name())
            .unwrap_or("")
            .to_string();

        let mut data = Vec::new();
        while let Some(chunk) = field
            .try_next()
            .await
            .map_err(|error| AppError::bad_request(error.to_string()))?
        {
            data.extend_from_slice(&chunk);
        }

        if name == "file" {
            file_bytes = Some(data);
        }
    }

    let Some(data) = file_bytes else {
        return Ok(HttpResponse::BadRequest()
            .json(json!({ "success": false, "error": "No database file provided" })));
    };

    match database_admin::import_database(&state.db, &state.config.db_path, &data).await {
        Ok(()) => Ok(HttpResponse::Ok().json(json!({
            "success": true,
            "message": "Database imported and validated successfully",
        }))),
        Err(ImportError::Invalid(error)) => {
            Ok(HttpResponse::BadRequest().json(json!({ "success": false, "error": error })))
        }
        Err(ImportError::Failed(error)) => Ok(HttpResponse::InternalServerError().json(json!({
            "success": false,
            "error": format!("Import failed: {error}"),
        }))),
    }
}

fn rss_mb() -> f64 {
    let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
    for line in status.lines() {
        if let Some(value) = line.strip_prefix("VmRSS:") {
            let kb: f64 = value
                .trim()
                .trim_end_matches(" kB")
                .trim()
                .parse()
                .unwrap_or(0.0);
            return (kb / 1024.0 * 100.0).round() / 100.0;
        }
    }
    0.0
}

async fn system(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to admin management")?;
    let state = guards::state(&req)?;

    let db_size = std::fs::metadata(&state.config.db_path)
        .map(|meta| meta.len())
        .unwrap_or(0);

    Ok(HttpResponse::Ok().json(json!({
        "version": "1.0.0",
        // Kept for dashboard shape compatibility; this runtime is Rust.
        "bunVersion": "1.0.0",
        "uptimeSeconds": state.started_at.elapsed().as_secs(),
        "memory": {
            "rssMb": rss_mb(),
            // Rust has no managed heap; the field is part of the dashboard contract.
            "heapUsedMb": 0,
        },
        "dbSizeBytes": db_size,
        "dbPath": state.config.db_path,
    })))
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/api/admin")
            .route("/settings/optimizations", web::get().to(get_optimizations))
            .route(
                "/settings/optimizations",
                web::post().to(update_optimizations),
            )
            .route("/cache/clear", web::post().to(clear_cache))
            .route(
                "/telemetry/clear-errors",
                web::post().to(clear_telemetry_errors),
            )
            .route("/db/export", web::get().to(db_export))
            .route("/db/import", web::post().to(db_import))
            .route("/system", web::get().to(system)),
    );
}
