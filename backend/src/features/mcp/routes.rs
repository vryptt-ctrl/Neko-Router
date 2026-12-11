//! `/mcp`: stateless MCP Streamable HTTP endpoint, ported from
//! `src/routes/mcp.ts`.
//!
//! Guarded like every management route: a dashboard session, an admin JWT,
//! or a Router Integration API key (`nr-api-...`).

use actix_web::{http::header, web, HttpRequest, HttpResponse};
use futures_util::FutureExt;
use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::mcp::server;
use crate::features::mcp::tools::ToolAuth;
use crate::platform::security::guards::{self, AuthContext};

fn unauthorized() -> HttpResponse {
    HttpResponse::Unauthorized().json(json!({
        "jsonrpc": "2.0",
        "id": null,
        "error": { "code": -32001, "message": "Unauthorized" },
    }))
}

async fn post(
    req: HttpRequest,
    auth: AuthContext,
    payload: web::Bytes,
) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;
    if !auth.is_authorized() {
        return Ok(unauthorized());
    }

    let payload: Value = match serde_json::from_slice(&payload) {
        Ok(value) => value,
        Err(_) => {
            return Ok(HttpResponse::BadRequest().json(json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32700, "message": "Parse error" },
            })))
        }
    };

    let tool_auth = ToolAuth {
        is_admin: auth.is_admin,
        is_owner: auth.is_owner,
        via_router_key: auth.api_key.is_some(),
        user_id: auth.user.as_ref().map(|user| user.id.clone()),
        client_key: None,
    };

    let outcome =
        std::panic::AssertUnwindSafe(server::handle_mcp_payload(&state, &tool_auth, &payload))
            .catch_unwind()
            .await;

    Ok(match outcome {
        Ok(Some(response)) => HttpResponse::Ok().json(response),
        // Notifications get no JSON-RPC response; the transport replies 202.
        Ok(None) => HttpResponse::Accepted().finish(),
        Err(_) => HttpResponse::Ok().json(server::internal_error("Internal error")),
    })
}

async fn get(auth: AuthContext) -> HttpResponse {
    if !auth.is_authorized() {
        return unauthorized();
    }
    HttpResponse::MethodNotAllowed()
        .insert_header((header::ALLOW, "POST"))
        .content_type("text/plain; charset=utf-8")
        .body("SSE stream is not supported. Use POST with JSON-RPC.")
}

async fn delete(auth: AuthContext) -> HttpResponse {
    if !auth.is_authorized() {
        return unauthorized();
    }
    HttpResponse::MethodNotAllowed()
        .insert_header((header::ALLOW, "POST"))
        .content_type("text/plain; charset=utf-8")
        .body("Sessions are not used by this stateless server.")
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::resource("/mcp")
            .route(web::post().to(post))
            .route(web::get().to(get))
            .route(web::delete().to(delete)),
    );
}
