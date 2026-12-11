//! `/v1/*` gateway routes. Phase 3 starts with the public directory and the
//! models list; chat/messages proxying follows in the next increment.

use actix_web::{web, HttpRequest, HttpResponse};
use rand::seq::IndexedRandom;
use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::admin::optimizer;
use crate::features::models::catalog as model_catalog;
use crate::platform::security::client_auth::{
    authenticate_client_key, ClientAuthFormat, ClientAuthOptions,
};
use crate::platform::security::guards;
use crate::platform::util::now_ms;

const MOTIVATIONAL_QUOTES: [(&str, &str); 8] = [
    ("Talk is cheap. Show me the code.", "Linus Torvalds"),
    (
        "Simplicity is prerequisite for reliability.",
        "Edsger W. Dijkstra",
    ),
    ("Make it work, make it right, make it fast.", "Kent Beck"),
    (
        "First, solve the problem. Then, write the code.",
        "John Johnson",
    ),
    (
        "Bukan karena mudah kita berani, tapi karena kita berani maka semuanya menjadi mungkin.",
        "Seneca",
    ),
    (
        "Jangan takut melangkah perlahan, takutlah jika hanya berdiam diri.",
        "Pepatah",
    ),
    (
        "Disiplin dan konsistensi adalah jembatan antara impian dan pencapaian.",
        "Jim Rohn",
    ),
    (
        "The best way to predict the future is to invent it.",
        "Alan Kay",
    ),
];

fn format_uptime(total_seconds: u64) -> String {
    if total_seconds == 0 {
        return "0s".to_string();
    }
    let days = total_seconds / 86_400;
    let hours = (total_seconds % 86_400) / 3_600;
    let minutes = (total_seconds % 3_600) / 60;
    let seconds = total_seconds % 60;

    let mut parts = Vec::new();
    if days > 0 {
        parts.push(format!("{days}d"));
    }
    if hours > 0 {
        parts.push(format!("{hours}h"));
    }
    if minutes > 0 {
        parts.push(format!("{minutes}m"));
    }
    parts.push(format!("{seconds}s"));
    parts.join(" ")
}

fn rss_bytes() -> u64 {
    let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
    for line in status.lines() {
        if let Some(value) = line.strip_prefix("VmRSS:") {
            let kb: u64 = value
                .trim()
                .trim_end_matches(" kB")
                .trim()
                .parse()
                .unwrap_or(0);
            return kb * 1024;
        }
    }
    0
}

fn format_bytes(bytes: u64) -> String {
    if bytes == 0 {
        return "0 B".to_string();
    }
    let units = ["B", "KB", "MB", "GB", "TB"];
    let mut value = bytes as f64;
    let mut unit = 0;
    while value >= 1024.0 && unit < units.len() - 1 {
        value /= 1024.0;
        unit += 1;
    }
    let rounded = (value * 100.0).round() / 100.0;
    format!("{rounded} {}", units[unit])
}

async fn directory(req: HttpRequest) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;
    let uptime = state.started_at.elapsed().as_secs();
    let (quote, author) = MOTIVATIONAL_QUOTES
        .choose(&mut rand::rng())
        .copied()
        .unwrap_or(("Talk is cheap. Show me the code.", "Linus Torvalds"));

    Ok(HttpResponse::Ok().json(json!({
        "status": "online",
        "gateway": "Neko-Router",
        "version": "1.0.0",
        "motivation": { "quote": quote, "author": author },
        "server": {
            "runtime": "Rust (actix-web)",
            "platform": format!("{} ({})", std::env::consts::OS, std::env::consts::ARCH),
            "os": std::env::consts::OS,
            "cpus": {
                "model": "Unknown",
                "cores": std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1),
            },
            "memory": {
                "rss": format_bytes(rss_bytes()),
                "heap_used": "0 B",
                "heap_total": "0 B",
                "system_total_ram": "0 B",
                "system_free_ram": "0 B",
            },
            "uptime": format_uptime(uptime),
            "uptime_seconds": uptime,
            "timestamp": now_ms(),
        },
        "endpoints": [
            { "method": "POST", "path": "/v1/chat/completions", "auth": "Bearer <client_key> or x-api-key: <client_key>", "description": "OpenAI-compatible Chat Completions API with streaming, failover and telemetry." },
            { "method": "POST", "path": "/v1/messages", "auth": "x-api-key: <client_key> or Bearer <client_key>", "description": "Anthropic-compatible Messages API." },
            { "method": "GET", "path": "/v1/models", "auth": "Public / Optional Client Key", "description": "List active models across upstream providers in OpenAI format." },
            { "method": "GET", "path": "/v1/models/status", "auth": "Public / Optional Client Key", "description": "24-hour model health, latency and TPS metrics." },
            { "method": "GET", "path": "/health", "auth": "Public", "description": "Healthcheck probe." }
        ],
    })))
}

async fn chat_completions(req: HttpRequest, payload: web::Bytes) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;

    if let Some(response) = optimizer::check_https_requirement(&state, &req).await {
        return Ok(response);
    }

    let client_key = authenticate_client_key(
        &state.db.read,
        req.headers(),
        ClientAuthFormat::OpenAi,
        ClientAuthOptions::required(),
    )
    .await?
    .expect("required auth always returns a key");

    let body: Value = match serde_json::from_slice(&payload) {
        Ok(value) => value,
        Err(_) => {
            return Ok(HttpResponse::BadRequest().json(json!({
                "error": {
                    "message": "Malformed JSON payload in request body",
                    "type": "invalid_request_error",
                }
            })))
        }
    };

    crate::features::proxy::service::openai::proxy_openai_chat_completions(
        &state,
        req.headers(),
        body,
        Some(&client_key),
    )
    .await
}

async fn messages(req: HttpRequest, payload: web::Bytes) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;

    if let Some(response) = optimizer::check_https_requirement(&state, &req).await {
        return Ok(response);
    }

    let client_key = authenticate_client_key(
        &state.db.read,
        req.headers(),
        ClientAuthFormat::Anthropic,
        ClientAuthOptions::required(),
    )
    .await?
    .expect("required auth always returns a key");

    let body: Value = match serde_json::from_slice(&payload) {
        Ok(value) => value,
        Err(_) => {
            return Ok(HttpResponse::BadRequest().json(json!({
                "type": "error",
                "error": {
                    "type": "invalid_request_error",
                    "message": "Malformed JSON payload in request body",
                }
            })))
        }
    };

    crate::features::proxy::service::anthropic::proxy_anthropic_messages(
        &state,
        req.headers(),
        body,
        Some(&client_key),
    )
    .await
}

async fn count_tokens(req: HttpRequest, payload: web::Bytes) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;

    if let Some(response) = optimizer::check_https_requirement(&state, &req).await {
        return Ok(response);
    }

    authenticate_client_key(
        &state.db.read,
        req.headers(),
        ClientAuthFormat::Anthropic,
        ClientAuthOptions::required(),
    )
    .await?;

    let body: Value = match serde_json::from_slice(&payload) {
        Ok(value) => value,
        Err(_) => {
            return Ok(HttpResponse::BadRequest().json(json!({
                "type": "error",
                "error": {
                    "type": "invalid_request_error",
                    "message": "Malformed JSON payload in request body",
                }
            })))
        }
    };

    Ok(HttpResponse::Ok().json(json!({
        "input_tokens": crate::features::compat::estimate_input_tokens(&body),
    })))
}

#[derive(serde::Deserialize)]
struct ModelStatusQuery {
    model: Option<String>,
}

async fn respond_model_status(
    req: HttpRequest,
    filter: Option<String>,
) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;

    if let Some(response) = optimizer::check_https_requirement(&state, &req).await {
        return Ok(response);
    }

    let client_key = authenticate_client_key(
        &state.db.read,
        req.headers(),
        ClientAuthFormat::OpenAi,
        ClientAuthOptions {
            required: false,
            invalid_message: Some("Invalid API key provided".to_string()),
            invalid_param: Some(Some(Value::Null)),
        },
    )
    .await?;

    let body = model_catalog::model_status_response(
        &state.db,
        &state.http,
        client_key.as_ref(),
        Some(req.headers()),
        filter.as_deref().unwrap_or(""),
    )
    .await?;

    Ok(HttpResponse::Ok().json(body))
}

async fn model_status(
    req: HttpRequest,
    query: web::Query<ModelStatusQuery>,
) -> Result<HttpResponse, AppError> {
    respond_model_status(req, query.model.clone()).await
}

async fn model_status_by_path(
    req: HttpRequest,
    path: web::Path<String>,
) -> Result<HttpResponse, AppError> {
    respond_model_status(req, Some(path.into_inner())).await
}

async fn models(req: HttpRequest) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;

    if let Some(response) = optimizer::check_https_requirement(&state, &req).await {
        return Ok(response);
    }

    // Optional key: invalid keys are rejected, anonymous access is allowed.
    let client_key = authenticate_client_key(
        &state.db.read,
        req.headers(),
        ClientAuthFormat::OpenAi,
        ClientAuthOptions {
            required: false,
            invalid_message: Some("Invalid API key provided".to_string()),
            invalid_param: Some(Some(Value::Null)),
        },
    )
    .await?;

    let data = model_catalog::available_models(
        &state.db,
        &state.http,
        client_key.as_ref(),
        Some(req.headers()),
    )
    .await?;

    Ok(HttpResponse::Ok().json(json!({ "object": "list", "data": data })))
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/v1")
            .route("", web::get().to(directory))
            .route("/", web::get().to(directory))
            .route("/models", web::get().to(models))
            .route("/models/status", web::get().to(model_status))
            .route("/models/info", web::get().to(model_status))
            .route(
                "/models/{model}/status",
                web::get().to(model_status_by_path),
            )
            .route("/models/{model}/info", web::get().to(model_status_by_path))
            .route("/chat/completions", web::post().to(chat_completions))
            .route("/messages", web::post().to(messages))
            .route("/messages/count_tokens", web::post().to(count_tokens)),
    )
    .route("/models", web::get().to(models))
    .route("/models/status", web::get().to(model_status))
    .route("/models/info", web::get().to(model_status))
    .route(
        "/models/{model}/status",
        web::get().to(model_status_by_path),
    )
    .route("/models/{model}/info", web::get().to(model_status_by_path));
}
