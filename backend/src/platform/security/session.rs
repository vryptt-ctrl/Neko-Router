//! Session cookie helpers matching the Bun backend's cookie attributes:
//! HttpOnly, SameSite=Lax, path `/`, 7 day max age, Secure only on HTTPS.

use actix_web::cookie::{time::Duration, Cookie, SameSite};
use actix_web::http::StatusCode;
use actix_web::{HttpRequest, HttpResponse};
use serde_json::Value;

use super::jwt::SESSION_TTL_SECONDS;

pub fn is_secure_request(req: &HttpRequest) -> bool {
    let forwarded = req
        .headers()
        .get("x-forwarded-proto")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(',').next())
        .map(|value| value.trim().eq_ignore_ascii_case("https"))
        .unwrap_or(false);

    forwarded || req.connection_info().scheme() == "https"
}

pub fn session_cookie(token: &str, secure: bool) -> Cookie<'static> {
    Cookie::build("session", token.to_string())
        .http_only(true)
        .secure(secure)
        .max_age(Duration::seconds(SESSION_TTL_SECONDS))
        .path("/")
        .same_site(SameSite::Lax)
        .finish()
}

pub fn cleared_session_cookie() -> Cookie<'static> {
    Cookie::build("session", "")
        .http_only(true)
        .path("/")
        .same_site(SameSite::Lax)
        .max_age(Duration::seconds(0))
        .finish()
}

pub fn json_with_cookie(status: StatusCode, body: Value, cookie: Cookie<'static>) -> HttpResponse {
    let mut builder = HttpResponse::build(status);
    builder.cookie(cookie);
    builder.json(body)
}

pub fn json_with_cleared_cookie(status: StatusCode, body: Value) -> HttpResponse {
    json_with_cookie(status, body, cleared_session_cookie())
}
