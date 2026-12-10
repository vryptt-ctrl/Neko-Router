//! Shared application state handed to every handler through `web::Data`.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;

use crate::auth::rate_limit::LoginRateLimiter;
use crate::config::Config;
use crate::db::Databases;
use crate::services::routing::RouterState;
use crate::services::telemetry::ActiveRequests;

#[derive(Clone)]
pub struct AppState {
    pub config: Config,
    pub db: Databases,
    pub jwt_secret: String,
    pub http: reqwest::Client,
    /// Shared across workers, mirroring the module-level maps in TypeScript.
    pub login_rate_limiter: Arc<LoginRateLimiter>,
    pub active_requests: Arc<ActiveRequests>,
    pub router: Arc<RouterState>,
    /// Sliding-window request counters per client key (`checkClientRateLimit`).
    pub rate_limits: Arc<Mutex<HashMap<String, Vec<i64>>>>,
    /// GitHub OAuth token -> (Copilot session token, expiry seconds).
    pub copilot_tokens: Arc<Mutex<HashMap<String, (String, i64)>>>,
    pub started_at: std::time::Instant,
}

impl AppState {
    pub fn new(config: Config, db: Databases, jwt_secret: String) -> Self {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            config,
            db,
            jwt_secret,
            http,
            login_rate_limiter: Arc::new(LoginRateLimiter::default()),
            active_requests: Arc::new(ActiveRequests::default()),
            router: RouterState::new(),
            rate_limits: Arc::new(Mutex::new(HashMap::new())),
            copilot_tokens: Arc::new(Mutex::new(HashMap::new())),
            started_at: std::time::Instant::now(),
        }
    }
}
