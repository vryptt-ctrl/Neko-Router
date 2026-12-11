//! Route wiring shared by the server and integration tests.

use actix_web::{web, Responder};

use crate::features;
use crate::platform::http::docs;
use crate::platform::util::now_ms;

/// Maximum request body size, matching the Bun server default
/// (`Bun.serve` maxRequestBodySize = 128 MB). Actix defaults to 256 KB for
/// `web::Bytes` and 2 MB for `web::Json`, which rejected large AI requests.
pub const MAX_REQUEST_BODY_BYTES: usize = 128 * 1024 * 1024;

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.app_data(web::PayloadConfig::new(MAX_REQUEST_BODY_BYTES))
        .app_data(web::JsonConfig::default().limit(MAX_REQUEST_BODY_BYTES))
        .route("/health", web::get().to(health))
        .configure(features::auth::routes::configure)
        .configure(features::auth::users::configure)
        .configure(features::auth::invites::configure)
        .configure(features::keys::client_keys::configure)
        .configure(features::keys::router_keys::configure)
        .configure(features::providers::upstream_oauth::configure)
        .configure(features::providers::upstreams::configure)
        .configure(features::providers::api_providers::configure)
        .configure(features::playground::routes::configure)
        .configure(features::models::aliases_routes::configure)
        .configure(features::telemetry::routes::configure)
        .configure(features::admin::routes::configure)
        .configure(features::models::routes::configure)
        // The `/v1/tools` scope must be registered before the broader `/v1`
        // scope: actix's router does not search sideways after a prefix match.
        .configure(features::tools::routes::configure)
        .configure(features::proxy::routes::configure)
        .configure(features::mcp::routes::configure)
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
