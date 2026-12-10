use actix_cors::Cors;
use actix_web::http::header::{self, HeaderName};
use actix_web::middleware::from_fn;
use actix_web::{web, App, HttpServer};
use neko_router::config::Config;
use neko_router::db::Databases;
use neko_router::middleware::security::security_headers;
use neko_router::state::AppState;
use neko_router::{app, web as web_frontend};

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
    let jwt_secret = neko_router::db::jwt_secret(&databases.read)
        .await
        .map_err(|error| std::io::Error::other(error.to_string()))?;
    let state = AppState::new(config.clone(), databases, jwt_secret);

    let dist = web_frontend::dist_dir();
    let origins = config.cors_origins.clone();
    let host = config.host.clone();
    let port = config.port;

    tracing::info!("Neko-Router (Rust) listening on http://{host}:{port}");

    HttpServer::new(move || {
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
    .run()
    .await
}
