//! `/v1/tools/*`: web search and readable fetch, ported from
//! `src/routes/tools.ts`.

use std::time::Instant;

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;

use crate::error::AppError;
use crate::features::admin::optimizer;
use crate::features::telemetry::service::{self as telemetry, ToolTelemetryEvent};
use crate::features::tools::fetch::fetch_web_page;
use crate::features::tools::search::search_duck_duck_go;
use crate::platform::db::models::ClientKey;
use crate::platform::security::client_auth::{
    authenticate_client_key, check_client_rate_limit, ClientAuthFormat, ClientAuthOptions,
};
use crate::platform::security::guards;
use crate::state::AppState;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchBody {
    query: Option<String>,
    max_results: Option<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FetchBody {
    url: Option<String>,
    max_chars: Option<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SearchQuery {
    q: Option<String>,
    query: Option<String>,
    max_results: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FetchQuery {
    url: Option<String>,
    max_chars: Option<String>,
}

/// JavaScript `Number(value)` for the optional numeric query parameters.
fn parse_number(raw: Option<String>) -> Option<f64> {
    raw.and_then(|value| value.trim().parse::<f64>().ok())
        .filter(|value| value.is_finite())
}

fn to_i64(value: Option<f64>) -> Option<i64> {
    value
        .filter(|value| value.is_finite())
        .map(|value| value as i64)
}

fn elapsed_ms(started: Instant) -> i64 {
    (started.elapsed().as_millis() as i64).max(1)
}

fn record_tool(state: &AppState, client_key: &ClientKey, mut event: ToolTelemetryEvent) {
    event.client_key_id = Some(client_key.id.clone());
    event.client_key_name = Some(client_key.name.clone());
    telemetry::record_tool_telemetry(&state.db, event);
}

async fn authorize(state: &AppState, req: &HttpRequest) -> Result<ClientKey, AppError> {
    let client_key = authenticate_client_key(
        &state.db.read,
        req.headers(),
        ClientAuthFormat::OpenAi,
        ClientAuthOptions::required(),
    )
    .await?
    .expect("required auth always returns a key");

    if let Some(limit) = client_key.rate_limit.filter(|limit| *limit > 0) {
        if !check_client_rate_limit(state, &client_key.id, Some(limit)) {
            return Err(AppError::new(
                actix_web::http::StatusCode::TOO_MANY_REQUESTS,
                format!("Rate limit exceeded. Key is restricted to {limit} requests per minute."),
            )
            .openai()
            .with_type("rate_limit_error")
            .with_code("rate_limit_exceeded"));
        }
    }

    Ok(client_key)
}

async fn run_search(
    state: &AppState,
    client_key: &ClientKey,
    query: Option<String>,
    max_results: Option<i64>,
) -> Result<HttpResponse, AppError> {
    let started = Instant::now();
    let raw_query = query.clone().unwrap_or_default();

    if raw_query.trim().is_empty() {
        record_tool(
            state,
            client_key,
            ToolTelemetryEvent {
                tool_type: "search".to_string(),
                query: query.clone(),
                status_code: 400,
                duration_ms: elapsed_ms(started),
                error_message: Some("Query parameter 'query' is required.".to_string()),
                ..Default::default()
            },
        );
        return Err(
            AppError::bad_request("Query parameter 'query' is required.")
                .openai()
                .with_code("missing_query"),
        );
    }

    match search_duck_duck_go(&state.http, &raw_query, max_results).await {
        Ok(result) => {
            record_tool(
                state,
                client_key,
                ToolTelemetryEvent {
                    tool_type: "search".to_string(),
                    provider: Some(result.provider.clone()),
                    query: Some(result.query.clone()),
                    status_code: 200,
                    duration_ms: elapsed_ms(started),
                    result_count: Some(result.count as i64),
                    ..Default::default()
                },
            );
            Ok(HttpResponse::Ok().json(result))
        }
        Err(message) => {
            record_tool(
                state,
                client_key,
                ToolTelemetryEvent {
                    tool_type: "search".to_string(),
                    query: Some(raw_query.trim().to_string()),
                    status_code: 502,
                    duration_ms: elapsed_ms(started),
                    error_message: Some(message.clone()),
                    ..Default::default()
                },
            );
            Err(
                AppError::new(actix_web::http::StatusCode::BAD_GATEWAY, message)
                    .openai()
                    .with_type("upstream_error")
                    .with_code("search_failed"),
            )
        }
    }
}

async fn run_fetch(
    state: &AppState,
    client_key: &ClientKey,
    url: Option<String>,
    max_chars: Option<i64>,
) -> Result<HttpResponse, AppError> {
    let started = Instant::now();
    let raw_url = url.clone().unwrap_or_default();

    if raw_url.trim().is_empty() {
        record_tool(
            state,
            client_key,
            ToolTelemetryEvent {
                tool_type: "fetch".to_string(),
                url: url.clone(),
                status_code: 400,
                duration_ms: elapsed_ms(started),
                error_message: Some("Parameter 'url' is required.".to_string()),
                ..Default::default()
            },
        );
        return Err(AppError::bad_request("Parameter 'url' is required.")
            .openai()
            .with_code("missing_url"));
    }

    match fetch_web_page(&state.http, &state.config, &raw_url, max_chars).await {
        Ok(result) => {
            record_tool(
                state,
                client_key,
                ToolTelemetryEvent {
                    tool_type: "fetch".to_string(),
                    url: Some(result.url.clone()),
                    status_code: 200,
                    duration_ms: elapsed_ms(started),
                    content_length: Some(result.content.chars().count() as i64),
                    ..Default::default()
                },
            );
            Ok(HttpResponse::Ok().json(result))
        }
        Err(message) => {
            record_tool(
                state,
                client_key,
                ToolTelemetryEvent {
                    tool_type: "fetch".to_string(),
                    url: Some(raw_url.trim().to_string()),
                    status_code: 502,
                    duration_ms: elapsed_ms(started),
                    error_message: Some(message.clone()),
                    ..Default::default()
                },
            );
            Err(
                AppError::new(actix_web::http::StatusCode::BAD_GATEWAY, message)
                    .openai()
                    .with_type("upstream_error")
                    .with_code("fetch_failed"),
            )
        }
    }
}

async fn search_post(
    req: HttpRequest,
    body: web::Json<SearchBody>,
) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;
    if let Some(response) = optimizer::check_https_requirement(&state, &req).await {
        return Ok(response);
    }
    let client_key = authorize(&state, &req).await?;
    run_search(
        &state,
        &client_key,
        body.query.clone(),
        to_i64(body.max_results),
    )
    .await
}

async fn search_get(
    req: HttpRequest,
    query: web::Query<SearchQuery>,
) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;
    if let Some(response) = optimizer::check_https_requirement(&state, &req).await {
        return Ok(response);
    }
    let client_key = authorize(&state, &req).await?;
    let search_query = query.q.clone().or_else(|| query.query.clone());
    run_search(
        &state,
        &client_key,
        search_query,
        to_i64(parse_number(query.max_results.clone())),
    )
    .await
}

async fn fetch_post(
    req: HttpRequest,
    body: web::Json<FetchBody>,
) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;
    if let Some(response) = optimizer::check_https_requirement(&state, &req).await {
        return Ok(response);
    }
    let client_key = authorize(&state, &req).await?;
    run_fetch(
        &state,
        &client_key,
        body.url.clone(),
        to_i64(body.max_chars),
    )
    .await
}

async fn fetch_get(
    req: HttpRequest,
    query: web::Query<FetchQuery>,
) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;
    if let Some(response) = optimizer::check_https_requirement(&state, &req).await {
        return Ok(response);
    }
    let client_key = authorize(&state, &req).await?;
    run_fetch(
        &state,
        &client_key,
        query.url.clone(),
        to_i64(parse_number(query.max_chars.clone())),
    )
    .await
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/v1/tools")
            .route("/search", web::post().to(search_post))
            .route("/search", web::get().to(search_get))
            .route("/fetch", web::post().to(fetch_post))
            .route("/fetch", web::get().to(fetch_get)),
    );
}
