//! Request authentication.
//!
//! Mirrors `src/middleware/auth.ts`: session cookie first, then a bearer JWT,
//! then a router integration key (`nr-api-...`) via bearer or `x-api-key` /
//! `x-router-key`.

use actix_web::dev::Payload;
use actix_web::http::header;
use actix_web::{web, FromRequest, HttpRequest};
use futures_util::future::LocalBoxFuture;

use crate::error::AppError;
use crate::platform::db::models::{ApiKey, User};
use crate::platform::db::repo::users;
use crate::state::AppState;

use super::jwt;

pub fn state(req: &HttpRequest) -> Result<web::Data<AppState>, AppError> {
    req.app_data::<web::Data<AppState>>()
        .cloned()
        .ok_or_else(|| AppError::internal("App state is not configured"))
}

pub async fn resolve_user_token(state: &AppState, token: &str) -> Option<User> {
    let claims = jwt::verify(&state.jwt_secret, token)?;
    let user = users::find_by_id(&state.db.read, &claims.sub)
        .await
        .ok()??;
    if user.is_active != 0 && claims.tv == user.token_version {
        Some(user)
    } else {
        None
    }
}

/// Session-cookie-only resolution, used by `/api/auth/status`, `/me`,
/// `/change-password` and `/logout-all` exactly like the TypeScript handlers.
pub async fn session_user(req: &HttpRequest) -> Option<User> {
    let state = state(req).ok()?;
    let cookie = req.cookie("session")?;
    resolve_user_token(&state, cookie.value()).await
}

#[derive(Debug, Clone)]
pub struct AuthContext {
    pub is_admin: bool,
    pub is_owner: bool,
    pub user: Option<User>,
    pub api_key: Option<ApiKey>,
}

impl AuthContext {
    pub fn is_authorized(&self) -> bool {
        self.is_admin || self.api_key.is_some()
    }

    pub fn require_authorized(&self, message: &str) -> Result<(), AppError> {
        if self.is_authorized() {
            Ok(())
        } else {
            Err(AppError::unauthorized(message).simple())
        }
    }

    pub fn require_owner(&self) -> Result<(), AppError> {
        if self.is_owner {
            Ok(())
        } else {
            Err(AppError::forbidden("Owner access required").simple())
        }
    }

    pub fn require_admin_or_key(&self, message: &str) -> Result<(), AppError> {
        if self.is_admin || self.api_key.is_some() {
            Ok(())
        } else {
            Err(AppError::unauthorized(message).simple())
        }
    }
}

async fn resolve(req: &HttpRequest) -> Result<AuthContext, actix_web::Error> {
    let state = state(req).map_err(actix_web::Error::from)?;

    let mut user: Option<User> = None;
    let mut api_key: Option<ApiKey> = None;
    let mut is_admin = false;

    if let Some(cookie) = req.cookie("session") {
        if let Some(found) = resolve_user_token(&state, cookie.value()).await {
            user = Some(found);
            is_admin = true;
        }
    }

    let auth_header = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);

    if let Some(value) = auth_header {
        if let Some(token) = value.strip_prefix("Bearer ") {
            let token = token.trim().to_string();
            if !is_admin {
                if let Some(found) = resolve_user_token(&state, &token).await {
                    user = Some(found);
                    is_admin = true;
                }
            }
            if !is_admin {
                api_key = users::validate_api_key(&state.db.write, &token)
                    .await
                    .map_err(AppError::from)
                    .map_err(actix_web::Error::from)?;
            }
        }
    }

    if api_key.is_none() && !is_admin {
        let header_key = req
            .headers()
            .get("x-api-key")
            .or_else(|| req.headers().get("x-router-key"))
            .and_then(|value| value.to_str().ok())
            .map(|value| value.trim().to_string());

        if let Some(key) = header_key {
            api_key = users::validate_api_key(&state.db.write, &key)
                .await
                .map_err(AppError::from)
                .map_err(actix_web::Error::from)?;
        }
    }

    let is_owner = user.as_ref().map(|u| u.role == "owner").unwrap_or(false);

    Ok(AuthContext {
        is_admin,
        is_owner,
        user,
        api_key,
    })
}

impl FromRequest for AuthContext {
    type Error = actix_web::Error;
    type Future = LocalBoxFuture<'static, Result<Self, Self::Error>>;

    fn from_request(req: &HttpRequest, _payload: &mut Payload) -> Self::Future {
        let req = req.clone();
        Box::pin(async move { resolve(&req).await })
    }
}
