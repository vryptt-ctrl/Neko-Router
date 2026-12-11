//! Shared application state handed to every handler through `web::Data`.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;

use crate::config::Config;
use crate::features::proxy::routing::RouterState;
use crate::features::telemetry::service::ActiveRequests;
use crate::platform::db::Databases;
use crate::platform::security::rate_limit::LoginRateLimiter;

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
    /// Device code -> (last poll time, last poll result), mirroring
    /// `lastPollMap` in `src/services/copilot.ts`.
    pub copilot_polls: Arc<Mutex<HashMap<String, (i64, serde_json::Value)>>>,
    /// Pending OpenAI Codex PKCE sessions keyed by OAuth state.
    pub codex_sessions:
        Arc<Mutex<HashMap<String, crate::features::providers::codex::CodexSession>>>,
    /// Guards against binding the local Codex callback listener twice.
    pub codex_callback_started: Arc<std::sync::atomic::AtomicBool>,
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
            copilot_polls: Arc::new(Mutex::new(HashMap::new())),
            codex_sessions: Arc::new(Mutex::new(HashMap::new())),
            codex_callback_started: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            started_at: std::time::Instant::now(),
        }
    }
}
