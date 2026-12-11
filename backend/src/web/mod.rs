//! Static dashboard serving with SPA fallback.
//!
//! The React frontend is built separately into `src/web/dist`; the Rust backend
//! only serves the produced files.

use std::path::{Component, Path, PathBuf};

use actix_files::NamedFile;
use actix_web::http::header::{self, HeaderValue};
use actix_web::http::Method;
use actix_web::middleware::Compress;
use actix_web::{web, Error, HttpRequest, HttpResponse};

/// Content-hashed asset filenames never change, so they can be cached forever.
const IMMUTABLE_CACHE: &str = "public, max-age=31536000, immutable";
/// Everything else (HTML, unhashed assets) must be revalidated.
const REVALIDATE_CACHE: &str = "no-cache";

pub fn dist_dir() -> PathBuf {
    // Prefer the path relative to the process working directory so packaged
    // deployments (Docker runs from /app with src/web/dist) work; fall back to
    // the repository layout when running from inside `backend/`.
    let local = PathBuf::from("src/web/dist");
    if local.is_dir() {
        return local;
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../src/web/dist")
}

pub fn configure(cfg: &mut web::ServiceConfig, dist: PathBuf) {
    cfg.app_data(web::Data::new(dist))
        // Compress only the static asset prefixes. Wrapping the whole app would
        // also compress API/proxy responses, and buffering can break SSE
        // streams, so the SPA fallback below stays uncompressed.
        .service(
            web::resource("/_web/{path:.*}")
                .wrap(Compress::default())
                .route(web::get().to(static_asset))
                .route(web::head().to(static_asset))
                // A resource defaults to 405; keep the old catch-all's 404.
                .default_service(web::to(not_found)),
        )
        .service(
            web::resource("/public/{path:.*}")
                .wrap(Compress::default())
                .route(web::get().to(static_asset))
                .route(web::head().to(static_asset))
                .default_service(web::to(not_found)),
        )
        .default_service(web::to(static_or_spa));
}

/// Serves a static asset below the dist directory, falling back to
/// `index.html` for unknown paths so client-side routes keep working.
async fn static_asset(req: HttpRequest, dist: web::Data<PathBuf>) -> Result<HttpResponse, Error> {
    serve(&req, dist.as_ref())
}

async fn not_found() -> HttpResponse {
    HttpResponse::NotFound().finish()
}

/// Serves an existing file under the dist directory, otherwise `index.html`.
/// Non-GET/HEAD requests fall through to a plain 404, mirroring the old
/// catch-all route which only registered `GET *`.
async fn static_or_spa(req: HttpRequest, dist: web::Data<PathBuf>) -> Result<HttpResponse, Error> {
    if req.method() != Method::GET && req.method() != Method::HEAD {
        return Ok(HttpResponse::NotFound().finish());
    }

    serve(&req, dist.as_ref())
}

fn serve(req: &HttpRequest, dist: &Path) -> Result<HttpResponse, Error> {
    let relative = req.path().trim_start_matches('/');
    if !relative.is_empty() {
        if let Some(path) = safe_join(dist, relative) {
            if path.is_file() {
                let cache = path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .map(cache_control_for)
                    .unwrap_or(REVALIDATE_CACHE);
                let response = NamedFile::open(path)?.into_response(req);
                return Ok(with_cache_control(response, cache));
            }
        }
    }

    let index = dist.join("index.html");
    if index.is_file() {
        Ok(with_cache_control(
            NamedFile::open(index)?.into_response(req),
            REVALIDATE_CACHE,
        ))
    } else {
        Ok(HttpResponse::NotFound()
            .content_type("text/plain; charset=utf-8")
            .body("Neko-Router frontend build not found"))
    }
}

fn with_cache_control(mut response: HttpResponse, cache: &'static str) -> HttpResponse {
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    response
}

/// Classifies a filename for caching: content-hashed assets (for example
/// `main.1a2b3c4d5e.js`) are immutable; everything else must revalidate.
fn cache_control_for(file_name: &str) -> &'static str {
    if is_content_hashed(file_name) {
        IMMUTABLE_CACHE
    } else {
        REVALIDATE_CACHE
    }
}

/// True when the filename embeds a hash: a dot, 8+ hex characters, then the
/// extension (for example `main.1a2b3c4d5e.js`).
fn is_content_hashed(file_name: &str) -> bool {
    let Some((stem, extension)) = file_name.rsplit_once('.') else {
        return false;
    };
    if extension.is_empty() {
        return false;
    }
    let Some((_, hash)) = stem.rsplit_once('.') else {
        return false;
    };
    hash.len() >= 8 && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn safe_join(root: &Path, relative: &str) -> Option<PathBuf> {
    let candidate = Path::new(relative);
    if !candidate
        .components()
        .all(|component| matches!(component, Component::Normal(_)))
    {
        return None;
    }
    Some(root.join(candidate))
}

#[cfg(test)]
mod tests {
    use super::*;
    use actix_web::{http::StatusCode, App};

    #[test]
    fn rejects_traversal() {
        assert!(safe_join(Path::new("/srv"), "../etc/passwd").is_none());
        assert!(safe_join(Path::new("/srv"), "/etc/passwd").is_none());
        assert_eq!(
            safe_join(Path::new("/srv"), "assets/app.js"),
            Some(PathBuf::from("/srv/assets/app.js"))
        );
    }

    #[test]
    fn detects_content_hashed_filenames() {
        assert!(is_content_hashed("main.1a2b3c4d5e.js"));
        assert!(is_content_hashed("chunk.ABCDEF12.css"));
        assert!(is_content_hashed("app.0123456789abcdef.svg"));
        assert!(!is_content_hashed("main.js"));
        assert!(!is_content_hashed("main.1a2b3c4.js"));
        assert!(!is_content_hashed("main.nothex12.js"));
        assert!(!is_content_hashed("index.html"));
        assert!(!is_content_hashed("fonts.woff2"));
    }

    #[test]
    fn cache_control_matches_content_hash() {
        assert_eq!(cache_control_for("main.1a2b3c4d5e.js"), IMMUTABLE_CACHE);
        assert_eq!(cache_control_for("main.js"), REVALIDATE_CACHE);
        assert_eq!(cache_control_for("index.html"), REVALIDATE_CACHE);
    }

    #[actix_web::test]
    async fn static_assets_are_compressed_and_cached() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("_web")).unwrap();
        std::fs::write(
            dir.path().join("_web/main.1a2b3c4d5e.js"),
            b"console.log('hello');",
        )
        .unwrap();
        let dist = dir.path().to_path_buf();

        let app =
            actix_web::test::init_service(App::new().configure(|cfg| configure(cfg, dist))).await;
        let req = actix_web::test::TestRequest::get()
            .uri("/_web/main.1a2b3c4d5e.js")
            .insert_header((header::ACCEPT_ENCODING, "gzip"))
            .to_request();
        let res = actix_web::test::call_service(&app, req).await;

        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(
            res.headers().get(header::CACHE_CONTROL).unwrap(),
            IMMUTABLE_CACHE
        );
        assert_eq!(res.headers().get(header::CONTENT_ENCODING).unwrap(), "gzip");
    }

    #[actix_web::test]
    async fn non_get_requests_are_not_served() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("_web")).unwrap();
        std::fs::write(dir.path().join("_web/main.js"), b"console.log('hello');").unwrap();
        let dist = dir.path().to_path_buf();

        let app =
            actix_web::test::init_service(App::new().configure(|cfg| configure(cfg, dist))).await;
        let req = actix_web::test::TestRequest::post()
            .uri("/_web/main.js")
            .to_request();
        let res = actix_web::test::call_service(&app, req).await;

        assert_eq!(res.status(), StatusCode::NOT_FOUND);
    }

    #[actix_web::test]
    async fn spa_fallback_is_not_cached_or_compressed() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("index.html"), b"<html></html>").unwrap();
        let dist = dir.path().to_path_buf();

        let app =
            actix_web::test::init_service(App::new().configure(|cfg| configure(cfg, dist))).await;
        let req = actix_web::test::TestRequest::get()
            .uri("/dashboard")
            .insert_header((header::ACCEPT_ENCODING, "gzip"))
            .to_request();
        let res = actix_web::test::call_service(&app, req).await;

        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(
            res.headers().get(header::CACHE_CONTROL).unwrap(),
            REVALIDATE_CACHE
        );
        assert!(res.headers().get(header::CONTENT_ENCODING).is_none());
    }
}
