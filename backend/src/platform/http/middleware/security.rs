//! Global security headers, ported from `src/middleware/security.ts`.
//!
//! Swagger UI relies on inline tooling/styles, so the strict CSP is skipped
//! there. HSTS is only sent on HTTPS requests (directly or via a reverse proxy
//! advertising `X-Forwarded-Proto`).

use actix_web::body::MessageBody;
use actix_web::dev::{ServiceRequest, ServiceResponse};
use actix_web::http::header::{HeaderName, HeaderValue};
use actix_web::middleware::Next;
use actix_web::Error;

const CSP: &str = "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

fn is_https(req: &ServiceRequest) -> bool {
    let forwarded = req
        .headers()
        .get("x-forwarded-proto")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(',').next())
        .map(|value| value.trim().eq_ignore_ascii_case("https"))
        .unwrap_or(false);

    forwarded || req.connection_info().scheme() == "https"
}

pub async fn security_headers<B: MessageBody>(
    req: ServiceRequest,
    next: Next<B>,
) -> Result<ServiceResponse<B>, Error> {
    let path = req.path().to_string();
    let https = is_https(&req);

    let mut res = next.call(req).await?;
    let headers = res.headers_mut();

    headers.insert(
        HeaderName::from_static("x-content-type-options"),
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        HeaderName::from_static("referrer-policy"),
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(
        HeaderName::from_static("x-frame-options"),
        HeaderValue::from_static("DENY"),
    );
    headers.insert(
        HeaderName::from_static("permissions-policy"),
        HeaderValue::from_static("camera=(), microphone=(), geolocation=()"),
    );

    if path != "/swagger" && !path.starts_with("/swagger/") {
        headers.insert(
            HeaderName::from_static("content-security-policy"),
            HeaderValue::from_static(CSP),
        );
    }

    if https {
        headers.insert(
            HeaderName::from_static("strict-transport-security"),
            HeaderValue::from_static("max-age=31536000; includeSubDomains"),
        );
    }

    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;
    use actix_web::{http::StatusCode, test, web, App, HttpResponse};

    #[actix_web::test]
    async fn adds_security_headers() {
        let app = test::init_service(
            App::new()
                .wrap(actix_web::middleware::from_fn(security_headers))
                .route("/", web::get().to(HttpResponse::Ok)),
        )
        .await;

        let req = test::TestRequest::get().uri("/").to_request();
        let res = test::call_service(&app, req).await;
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(
            res.headers().get("x-content-type-options").unwrap(),
            "nosniff"
        );
        assert_eq!(res.headers().get("x-frame-options").unwrap(), "DENY");
        assert!(res.headers().contains_key("content-security-policy"));
        assert!(!res.headers().contains_key("strict-transport-security"));
    }

    #[actix_web::test]
    async fn swagger_path_skips_csp_and_forwarded_https_adds_hsts() {
        let app = test::init_service(
            App::new()
                .wrap(actix_web::middleware::from_fn(security_headers))
                .route("/swagger", web::get().to(HttpResponse::Ok)),
        )
        .await;

        let req = test::TestRequest::get()
            .uri("/swagger")
            .insert_header(("x-forwarded-proto", "https"))
            .to_request();
        let res = test::call_service(&app, req).await;
        assert!(!res.headers().contains_key("content-security-policy"));
        assert!(res.headers().contains_key("strict-transport-security"));
    }
}
