//! `/api/telemetry/*`, ported from `src/routes/telemetry.ts`.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::json;

use crate::error::AppError;
use crate::features::telemetry::repo;
use crate::features::telemetry::service::{self as telemetry, TelemetryStatsOptions};
use crate::platform::security::guards::{self, AuthContext};

#[derive(Deserialize)]
struct StatsQuery {
    hours: Option<String>,
    since: Option<String>,
    all: Option<String>,
}

#[derive(Deserialize)]
struct LogsQuery {
    limit: Option<String>,
    offset: Option<String>,
}

#[derive(Deserialize)]
struct ToolLogsQuery {
    limit: Option<String>,
    offset: Option<String>,
    #[serde(rename = "type")]
    tool_type: Option<String>,
}

/// JavaScript `Number(value)`: empty string is 0, invalid input is NaN.
fn js_number(raw: &str) -> Option<f64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Some(0.0);
    }
    trimmed
        .parse::<f64>()
        .ok()
        .filter(|value| value.is_finite())
}

fn clamp_limit(raw: Option<&str>) -> i64 {
    let value = raw.and_then(js_number).unwrap_or(0.0);
    let value = if value == 0.0 { 50.0 } else { value };
    value.clamp(1.0, 100.0) as i64
}

fn clamp_offset(raw: Option<&str>) -> i64 {
    raw.and_then(js_number).unwrap_or(0.0).max(0.0) as i64
}

async fn active(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to telemetry")?;
    let state = guards::state(&req)?;
    Ok(HttpResponse::Ok().json(json!({
        "activeUpstreamIds": state.active_requests.active_upstream_ids(),
    })))
}

async fn stats(
    req: HttpRequest,
    query: web::Query<StatsQuery>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to telemetry")?;
    let state = guards::state(&req)?;

    let hours = query.hours.as_deref().unwrap_or("");

    let options = if query.all.as_deref() == Some("true") || hours == "all" || hours == "0" {
        TelemetryStatsOptions {
            all: true,
            since: None,
            time_range_ms: None,
        }
    } else if let Some(since) = query.since.as_deref().and_then(js_number) {
        if since > 0.0 {
            TelemetryStatsOptions {
                all: false,
                since: Some(since as i64),
                time_range_ms: None,
            }
        } else {
            let range_hours = hours
                .parse::<f64>()
                .ok()
                .filter(|value| *value != 0.0)
                .unwrap_or(24.0);
            TelemetryStatsOptions {
                all: false,
                since: None,
                time_range_ms: Some((range_hours * 60.0 * 60.0 * 1000.0) as i64),
            }
        }
    } else {
        let range_hours = hours
            .parse::<f64>()
            .ok()
            .filter(|value| *value != 0.0)
            .unwrap_or(24.0);
        TelemetryStatsOptions {
            all: false,
            since: None,
            time_range_ms: Some((range_hours * 60.0 * 60.0 * 1000.0) as i64),
        }
    };

    let body = telemetry::stats(&state.db.read, &state.active_requests, options).await?;
    Ok(HttpResponse::Ok().json(body))
}

async fn logs(
    req: HttpRequest,
    query: web::Query<LogsQuery>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to telemetry")?;
    let state = guards::state(&req)?;

    let limit = clamp_limit(query.limit.as_deref());
    let offset = clamp_offset(query.offset.as_deref());
    let logs = repo::recent_logs(&state.db.read, limit, offset).await?;
    Ok(HttpResponse::Ok().json(json!({ "logs": logs })))
}

async fn tool_logs(
    req: HttpRequest,
    query: web::Query<ToolLogsQuery>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to telemetry")?;
    let state = guards::state(&req)?;

    let limit = clamp_limit(query.limit.as_deref());
    let offset = clamp_offset(query.offset.as_deref());
    let tool_type = match query.tool_type.as_deref() {
        Some("search") => Some("search"),
        Some("fetch") => Some("fetch"),
        _ => None,
    };

    let logs = repo::recent_tool_logs(&state.db.read, limit, offset, tool_type).await?;
    Ok(HttpResponse::Ok().json(json!({ "logs": logs })))
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/api/telemetry")
            .route("/active", web::get().to(active))
            .route("/stats", web::get().to(stats))
            .route("/logs", web::get().to(logs))
            .route("/tool-logs", web::get().to(tool_logs)),
    );
}
