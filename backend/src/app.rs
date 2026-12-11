//! Route wiring shared by the server and integration tests.

use actix_web::{web, Responder};

use crate::util::now_ms;
use crate::{docs, routes};

/// Maximum request body size, matching the Bun server default
/// (`Bun.serve` maxRequestBodySize = 128 MB). Actix defaults to 256 KB for
/// `web::Bytes` and 2 MB for `web::Json`, which rejected large AI requests.
pub const MAX_REQUEST_BODY_BYTES: usize = 128 * 1024 * 1024;

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.app_data(web::PayloadConfig::new(MAX_REQUEST_BODY_BYTES))
        .app_data(web::JsonConfig::default().limit(MAX_REQUEST_BODY_BYTES))
        .route("/health", web::get().to(health))
        .configure(routes::auth::configure)
        .configure(routes::users::configure)
        .configure(routes::invites::configure)
        .configure(routes::keys::configure)
        .configure(routes::router_keys::configure)
        .configure(routes::upstream_oauth::configure)
        .configure(routes::upstreams::configure)
        .configure(routes::api_providers::configure)
        .configure(routes::playground::configure)
        .configure(routes::model_aliases::configure)
        .configure(routes::model_context::configure)
        .configure(routes::telemetry::configure)
        .configure(routes::admin::configure)
        .configure(routes::models::configure)
        // The `/v1/tools` scope must be registered before the broader `/v1`
        // scope: actix's router does not search sideways after a prefix match.
        .configure(routes::tools::configure)
        .configure(routes::proxy::configure)
        .configure(routes::mcp::configure)
        .configure(docs::configure);
}

async fn health() -> impl Responder {
    web::Json(serde_json::json!({
        "status": "ok",
        "timestamp": now_ms(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use actix_web::{http::StatusCode, test, App};

    #[actix_web::test]
    async fn health_returns_ok_and_timestamp() {
        let app = test::init_service(App::new().configure(configure)).await;
        let req = test::TestRequest::get().uri("/health").to_request();
        let res = test::call_service(&app, req).await;
        assert_eq!(res.status(), StatusCode::OK);

        let body: serde_json::Value = test::read_body_json(res).await;
        assert_eq!(body["status"], "ok");
        assert!(body["timestamp"].as_i64().unwrap() > 0);
    }
}
