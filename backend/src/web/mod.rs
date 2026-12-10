//! Static dashboard serving with SPA fallback.
//!
//! The React frontend is built separately into `src/web/dist`; the Rust backend
//! only serves the produced files.

use std::path::{Component, Path, PathBuf};

use actix_files::NamedFile;
use actix_web::http::Method;
use actix_web::{web, Error, HttpRequest, HttpResponse};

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
        .default_service(web::to(static_or_spa));
}

/// Serves an existing file under the dist directory, otherwise `index.html`.
/// Non-GET/HEAD requests fall through to a plain 404, mirroring the old
/// catch-all route which only registered `GET *`.
async fn static_or_spa(req: HttpRequest, dist: web::Data<PathBuf>) -> Result<HttpResponse, Error> {
    if req.method() != Method::GET && req.method() != Method::HEAD {
        return Ok(HttpResponse::NotFound().finish());
    }

    let relative = req.path().trim_start_matches('/');
    if !relative.is_empty() {
        if let Some(path) = safe_join(dist.as_ref(), relative) {
            if path.is_file() {
                return Ok(NamedFile::open_async(path).await?.into_response(&req));
            }
        }
    }

    let index = dist.join("index.html");
    if index.is_file() {
        Ok(NamedFile::open_async(index).await?.into_response(&req))
    } else {
        Ok(HttpResponse::NotFound()
            .content_type("text/plain; charset=utf-8")
            .body("Neko-Router frontend build not found"))
    }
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

    #[test]
    fn rejects_traversal() {
        assert!(safe_join(Path::new("/srv"), "../etc/passwd").is_none());
        assert!(safe_join(Path::new("/srv"), "/etc/passwd").is_none());
        assert_eq!(
            safe_join(Path::new("/srv"), "assets/app.js"),
            Some(PathBuf::from("/srv/assets/app.js"))
        );
    }
}
