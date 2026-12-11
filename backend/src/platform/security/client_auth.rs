//! Client key authentication and per-key limits, ported from
//! `src/services/client-auth.ts` and the guards in `services/proxy/openai.ts`.

use actix_web::http::header::{HeaderMap, AUTHORIZATION};
use actix_web::http::StatusCode;
use serde_json::Value;
use sqlx::SqlitePool;

use crate::error::AppError;
use crate::platform::db::models::ClientKey;
use crate::platform::db::repo::users;
use crate::platform::util::now_ms;
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClientAuthFormat {
    OpenAi,
    Anthropic,
}

#[derive(Debug, Clone, Default)]
pub struct ClientAuthOptions {
    /// When false, a missing key is allowed (public endpoints).
    pub required: bool,
    pub invalid_message: Option<String>,
    /// `Some(None)` omits `param`, `Some(Some(value))` includes it.
    pub invalid_param: Option<Option<Value>>,
}

impl ClientAuthOptions {
    pub fn required() -> Self {
        Self {
            required: true,
            ..Default::default()
        }
    }

    pub fn optional() -> Self {
        Self {
            required: false,
            ..Default::default()
        }
    }
}

fn provided_key(headers: &HeaderMap, prefer_x_api_key: bool) -> Option<String> {
    let bearer = headers
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    let x_api_key = headers
        .get("x-api-key")
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);

    if prefer_x_api_key {
        x_api_key.or(bearer)
    } else {
        bearer.or(x_api_key)
    }
}

pub async fn authenticate_client_key(
    pool: &SqlitePool,
    headers: &HeaderMap,
    format: ClientAuthFormat,
    options: ClientAuthOptions,
) -> Result<Option<ClientKey>, AppError> {
    let key = provided_key(headers, format == ClientAuthFormat::Anthropic);

    let Some(key) = key else {
        if !options.required {
            return Ok(None);
        }
        return Err(match format {
            ClientAuthFormat::OpenAi => AppError::unauthorized(
                "Missing API key. Pass your Neko-Router key via 'Authorization: Bearer <key>' or 'x-api-key: <key>'.",
            )
            .openai()
            .with_type("invalid_request_error")
            .with_code("invalid_api_key"),
            ClientAuthFormat::Anthropic => AppError::unauthorized(
                "Missing API key. Pass your Neko-Router key via 'x-api-key: <key>' or 'Authorization: Bearer <key>'.",
            )
            .anthropic(),
        });
    };

    let Some(client_key) = users::validate_client_key(pool, &key).await? else {
        let message = options
            .invalid_message
            .unwrap_or_else(|| "Invalid or inactive Neko-Router API key.".to_string());
        let mut error = match format {
            ClientAuthFormat::OpenAi => AppError::unauthorized(message)
                .openai()
                .with_type("invalid_request_error")
                .with_code("invalid_api_key"),
            ClientAuthFormat::Anthropic => AppError::unauthorized(message).anthropic(),
        };
        if let Some(param) = options.invalid_param {
            error = error.with_param(param);
        }
        return Err(error);
    };

    Ok(Some(client_key))
}

/// Port of `checkClientRateLimit`: sliding one-minute window per key.
pub fn check_client_rate_limit(
    state: &AppState,
    key_id: &str,
    max_per_minute: Option<i64>,
) -> bool {
    let Some(max) = max_per_minute.filter(|max| *max > 0) else {
        return true;
    };

    let now = now_ms();
    let window_start = now - 60_000;
    let mut map = state.rate_limits.lock();

    // Drop entries for keys that have not been used in a full window.
    if map.len() >= 1000 {
        map.retain(|_, timestamps| {
            timestamps
                .last()
                .map(|last| *last >= window_start)
                .unwrap_or(false)
        });
    }

    let mut timestamps: Vec<i64> = map
        .get(key_id)
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|timestamp| *timestamp > window_start)
        .collect();

    if timestamps.len() as i64 >= max {
        map.insert(key_id.to_string(), timestamps);
        return false;
    }

    timestamps.push(now);
    map.insert(key_id.to_string(), timestamps);
    true
}

pub fn thousands(value: i64) -> String {
    let negative = value < 0;
    let digits = value.abs().to_string();
    let mut out = String::new();
    for (index, ch) in digits.chars().rev().enumerate() {
        if index > 0 && index % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    let mut formatted: String = out.chars().rev().collect();
    if negative {
        formatted.insert(0, '-');
    }
    formatted
}

/// Returns a 429 error when the key has exhausted its token quota.
pub fn token_quota_error(client_key: &ClientKey) -> Option<AppError> {
    let limit = client_key.token_limit?;
    if limit > 0 && client_key.used_tokens >= limit {
        return Some(
            AppError::new(
                StatusCode::TOO_MANY_REQUESTS,
                format!(
                    "Token quota exceeded. Your key has consumed {} of {} allocated tokens.",
                    thousands(client_key.used_tokens),
                    thousands(limit)
                ),
            )
            .openai()
            .with_type("insufficient_quota")
            .with_code("insufficient_quota"),
        );
    }
    None
}

pub fn rate_limit_error(limit: i64) -> AppError {
    AppError::new(
        StatusCode::TOO_MANY_REQUESTS,
        format!("Rate limit exceeded. Key is restricted to {limit} requests per minute."),
    )
    .openai()
    .with_type("requests")
    .with_code("rate_limit_exceeded")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn thousands_separator_matches_to_locale_string() {
        assert_eq!(thousands(0), "0");
        assert_eq!(thousands(999), "999");
        assert_eq!(thousands(1_000), "1,000");
        assert_eq!(thousands(1_234_567), "1,234,567");
    }

    #[test]
    fn key_header_priority_depends_on_format() {
        use actix_web::http::header::HeaderName;

        let mut headers = HeaderMap::new();
        headers.insert(AUTHORIZATION, "Bearer bearer-key".parse().unwrap());
        headers.insert(
            HeaderName::from_static("x-api-key"),
            "x-key".parse().unwrap(),
        );
        assert_eq!(provided_key(&headers, false).as_deref(), Some("bearer-key"));
        assert_eq!(provided_key(&headers, true).as_deref(), Some("x-key"));
    }
}
