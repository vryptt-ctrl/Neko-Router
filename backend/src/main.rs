use actix_cors::Cors;
use actix_web::http::header::{self, HeaderName};
use actix_web::middleware::from_fn;
use actix_web::{web, App, HttpServer};
use neko_router::app;
use neko_router::config::Config;
use neko_router::features::telemetry::service::retention;
use neko_router::platform::db::Databases;
use neko_router::platform::env_watch;
use neko_router::platform::http::middleware::security::security_headers;
use neko_router::platform::http::web as web_frontend;
use neko_router::state::AppState;
use std::path::PathBuf;

fn build_cors(origins: &[String]) -> Cors {
    // Same-origin by default: with an empty allowlist every cross-origin
    // request is rejected, matching `origin: false` in the Bun backend.
    let mut cors = Cors::default()
        .allowed_methods(vec![
            "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS",
        ])
        .allowed_headers(vec![
            header::CONTENT_TYPE,
            header::AUTHORIZATION,
            header::ACCEPT,
            HeaderName::from_static("x-api-key"),
            HeaderName::from_static("anthropic-version"),
            HeaderName::from_static("anthropic-beta"),
        ])
        .supports_credentials()
        .max_age(3600);

    for origin in origins {
        cors = cors.allowed_origin(origin);
    }

    cors
}

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    dotenvy::dotenv().ok();

    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    let config = Config::from_env();
    let databases = Databases::initialize(&config)
        .await
        .map_err(|error| std::io::Error::other(error.to_string()))?;
    let jwt_secret = neko_router::platform::db::jwt_secret(&databases.read)
        .await
        .map_err(|error| std::io::Error::other(error.to_string()))?;
    let state = AppState::new(config.clone(), databases, jwt_secret);

    // Capture lifetime aggregates from existing telemetry BEFORE retention
    // prunes the raw logs (guarded by usage_meta, so it runs once).
    match retention::backfill_usage_stats(&state.db.write, false).await {
        Ok(0) => {}
        Ok(count) => tracing::info!("[Telemetry] Usage stats backfilled: {count} rows"),
        Err(error) => tracing::error!(%error, "Failed to backfill usage stats"),
    }

    // Retention housekeeping: once at startup, then hourly. The response
    // cache is pruned even when log retention is disabled.
    if config.telemetry_retention_hours <= 0.0 {
        tracing::info!("[Telemetry] Auto-pruning disabled — keeping full request history.");
    }
    retention::spawn_housekeeping(state.db.clone(), config.telemetry_retention_hours);

    let dist = web_frontend::dist_dir();
    let origins = config.cors_origins.clone();
    let host = config.host.clone();
    let port = config.port;

    tracing::info!("Neko-Router (Rust) listening on http://{host}:{port}");

    let server = HttpServer::new(move || {
        let dist = dist.clone();
        App::new()
            .wrap(build_cors(&origins))
            .wrap(from_fn(security_headers))
            .app_data(web::Data::new(state.clone()))
            .configure(app::configure)
            .configure(move |cfg| web_frontend::configure(cfg, dist))
    })
    .shutdown_timeout(30)
    .bind((host.as_str(), port))?
    .run();

    // Restart on `.env` changes, matching `src/index.ts`: shut down
    // gracefully (exit 0) and let the supervisor/container start a fresh
    // process that reloads the configuration.
    let (env_tx, env_rx) = tokio::sync::oneshot::channel();
    env_watch::spawn_env_watcher(PathBuf::from(".env"), move || {
        let _ = env_tx.send(());
    });
    let handle = server.handle();
    tokio::spawn(async move {
        if env_rx.await.is_ok() {
            tracing::warn!("⚙️  [.env] Configuration change detected! Restarting...");
            handle.stop(true).await;
        }
    });

    server.await
}
