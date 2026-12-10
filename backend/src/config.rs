//! Typed environment configuration, ported from `src/config/env.ts`.
//!
//! Every value is read once at startup. The `.env` file is loaded before this
//! runs (see `main.rs`), and a watcher restarts the process when it changes.

#[derive(Debug, Clone)]
pub struct Config {
    pub node_env: String,
    pub is_production: bool,

    pub port: u16,
    pub host: String,

    pub db_path: String,

    /// Optional. When empty or weak, a strong secret is generated and
    /// persisted in the `settings` table.
    pub jwt_secret: String,

    /// Empty means "same-origin only". Wildcards are dropped because
    /// credentialed CORS must never be combined with `*`.
    pub cors_origins: Vec<String>,

    /// Optional token required by the first-owner setup endpoint.
    pub setup_token: String,

    pub telemetry_retention_hours: f64,

    pub turnstile_site_key: String,
    pub turnstile_secret_key: String,

    pub antigravity_client_id: String,
    pub antigravity_client_secret: String,

    pub tools_allow_private_hosts: bool,
}

impl Config {
    pub fn from_env() -> Self {
        let node_env = read_string("NODE_ENV", "development");

        Self {
            is_production: node_env == "production",
            node_env,

            port: read_int("PORT", 3000, Some(0), Some(65535)) as u16,
            host: read_string("HOST", "0.0.0.0"),

            db_path: read_string("DB_PATH", "data/router.db"),

            jwt_secret: read_string("JWT_SECRET", ""),

            cors_origins: parse_cors_origins(&read_string("CORS_ORIGINS", "")),

            setup_token: read_string("SETUP_TOKEN", ""),

            telemetry_retention_hours: resolve_telemetry_retention_hours(),

            turnstile_site_key: read_string("TURNSTILE_SITE_KEY", ""),
            turnstile_secret_key: read_string("TURNSTILE_SECRET_KEY", ""),

            antigravity_client_id: read_string("ANTIGRAVITY_CLIENT_ID", ""),
            antigravity_client_secret: read_string("ANTIGRAVITY_CLIENT_SECRET", ""),

            tools_allow_private_hosts: read_bool("TOOLS_ALLOW_PRIVATE_HOSTS", false),
        }
    }
}

fn read_string(name: &str, fallback: &str) -> String {
    match std::env::var(name) {
        Ok(value) => value.trim().to_string(),
        Err(_) => fallback.to_string(),
    }
}

fn read_int(name: &str, fallback: i64, min: Option<i64>, max: Option<i64>) -> i64 {
    let raw = read_string(name, "");
    if raw.is_empty() {
        return fallback;
    }

    match js_parse_int(&raw) {
        Some(value) => value.clamp(min.unwrap_or(i64::MIN), max.unwrap_or(i64::MAX)),
        None => {
            tracing::warn!("[Config] Ignoring invalid {name}=\"{raw}\" (expected an integer).");
            fallback
        }
    }
}

/// JavaScript `parseInt` semantics: parse a leading integer, ignore the rest.
fn js_parse_int(raw: &str) -> Option<i64> {
    let trimmed = raw.trim_start();
    let bytes = trimmed.as_bytes();
    let mut index = 0;
    let mut negative = false;

    if index < bytes.len() {
        match bytes[index] {
            b'+' => index += 1,
            b'-' => {
                negative = true;
                index += 1;
            }
            _ => {}
        }
    }

    let start = index;
    let mut value: i64 = 0;
    while index < bytes.len() && bytes[index].is_ascii_digit() {
        value = value
            .saturating_mul(10)
            .saturating_add((bytes[index] - b'0') as i64);
        index += 1;
    }
    if index == start {
        return None;
    }

    Some(if negative { -value } else { value })
}

#[cfg(test)]
fn parse_int(raw: &str, fallback: i64, min: i64, max: i64) -> i64 {
    match js_parse_int(raw) {
        Some(value) => value.clamp(min, max),
        None => fallback,
    }
}

fn read_bool(name: &str, fallback: bool) -> bool {
    let raw = read_string(name, "").to_lowercase();
    if raw.is_empty() {
        return fallback;
    }
    matches!(raw.as_str(), "1" | "true" | "yes" | "on")
}

fn parse_list(raw: &str) -> Vec<String> {
    raw.split(',')
        .map(|item| item.trim().to_string())
        .filter(|item| !item.is_empty())
        .collect()
}

/// Wildcards are dropped because credentialed CORS must never allow `*`.
fn parse_cors_origins(raw: &str) -> Vec<String> {
    parse_list(raw)
        .into_iter()
        .filter(|origin| origin != "*")
        .collect()
}

fn resolve_telemetry_retention_hours() -> f64 {
    // Default 24h; 0 explicitly disables pruning (keep full log history).
    let raw = read_string("TELEMETRY_RETENTION_HOURS", "");
    if raw.is_empty() {
        return 24.0;
    }
    match raw.parse::<f64>() {
        Ok(hours) if hours.is_finite() => hours.max(0.0),
        _ => 24.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wildcard_cors_origin_is_dropped() {
        assert_eq!(
            parse_cors_origins("https://a.example, *, https://b.example"),
            vec!["https://a.example", "https://b.example"]
        );
    }

    #[test]
    fn port_is_clamped() {
        assert_eq!(parse_int("99999", 3000, 0, 65535), 65535);
        assert_eq!(parse_int("-1", 3000, 0, 65535), 0);
        assert_eq!(parse_int("8080", 3000, 0, 65535), 8080);
    }

    #[test]
    fn invalid_int_falls_back() {
        assert_eq!(parse_int("abc", 3000, 0, 65535), 3000);
        assert_eq!(parse_int("", 3000, 0, 65535), 3000);
    }

    #[test]
    fn parse_int_follows_javascript_prefix_semantics() {
        assert_eq!(parse_int("12abc", 0, 0, 65535), 12);
        assert_eq!(parse_int("  -42xyz", 0, -100, 100), -42);
        assert_eq!(parse_int("+7", 0, 0, 65535), 7);
    }
}
