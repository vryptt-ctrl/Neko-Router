//! `/api/auth/*`, ported from `src/routes/auth.ts`.

use actix_web::http::StatusCode;
use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::json;

use crate::error::AppError;
use crate::features::auth::service::{self as auth_service, CreateUserOutcome};
use crate::platform::db::models::PublicUser;
use crate::platform::db::repo::users;
use crate::platform::security::{guards, jwt, session};

const LOGIN_WINDOW_MS: i64 = 5 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS: usize = 10;

fn client_ip(req: &HttpRequest) -> Option<String> {
    req.headers()
        .get("cf-connecting-ip")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string)
        .or_else(|| {
            req.headers()
                .get("x-forwarded-for")
                .and_then(|value| value.to_str().ok())
                .and_then(|value| value.split(',').next())
                .map(|value| value.trim().to_string())
        })
        .or_else(|| {
            req.headers()
                .get("x-real-ip")
                .and_then(|value| value.to_str().ok())
                .map(str::to_string)
        })
}

fn fail(status: StatusCode, message: impl Into<String>) -> HttpResponse {
    HttpResponse::build(status).json(json!({
        "success": false,
        "message": message.into(),
    }))
}

fn sign_session(
    state: &crate::state::AppState,
    user: &crate::platform::db::models::User,
) -> String {
    jwt::sign(&state.jwt_secret, user).unwrap_or_default()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SetupBody {
    username: String,
    password: String,
    setup_token: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RegisterBody {
    invite_code: String,
    username: String,
    password: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginBody {
    username: String,
    password: String,
    turnstile_token: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChangePasswordBody {
    current_password: String,
    new_password: String,
}

async fn status(req: HttpRequest) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;
    let user = guards::session_user(&req).await;
    let turnstile = auth_service::turnstile_config(&state.db.read, &state.config).await;

    Ok(HttpResponse::Ok().json(json!({
        "setupRequired": !users::has_any_user(&state.db.read).await?,
        "setupTokenRequired": !state.config.setup_token.is_empty(),
        "authenticated": user.is_some(),
        "user": user.as_ref().map(PublicUser::from),
        "turnstileEnabled": turnstile.enabled,
        "turnstileSiteKey": if turnstile.enabled { turnstile.site_key } else { String::new() },
    })))
}

async fn setup(req: HttpRequest, body: web::Json<SetupBody>) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;

    if users::has_any_user(&state.db.read).await? {
        return Ok(fail(
            StatusCode::FORBIDDEN,
            "Setup has already been completed",
        ));
    }

    let rate_key = format!(
        "setup:{}",
        client_ip(&req).unwrap_or_else(|| "unknown".into())
    );
    if state
        .login_rate_limiter
        .is_limited(&rate_key, 5, 10 * 60 * 1000)
    {
        return Ok(fail(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many setup attempts",
        ));
    }

    if !state.config.setup_token.is_empty()
        && body.setup_token.as_deref() != Some(state.config.setup_token.as_str())
    {
        state.login_rate_limiter.record(&rate_key);
        return Ok(fail(StatusCode::FORBIDDEN, "Invalid setup token"));
    }

    match auth_service::create_user(
        &state.db.read,
        &state.db.write,
        &body.username,
        &body.password,
        "owner",
        true,
    )
    .await?
    {
        CreateUserOutcome::Failed(message) => {
            state.login_rate_limiter.record(&rate_key);
            Ok(fail(StatusCode::FORBIDDEN, message))
        }
        CreateUserOutcome::Created(user) => {
            state.login_rate_limiter.clear(&rate_key);
            let token = sign_session(&state, &user);
            let cookie = session::session_cookie(&token, session::is_secure_request(&req));
            Ok(session::json_with_cookie(
                StatusCode::OK,
                json!({ "success": true, "token": token, "user": PublicUser::from(&user) }),
                cookie,
            ))
        }
    }
}

async fn register(
    req: HttpRequest,
    body: web::Json<RegisterBody>,
) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;

    let rate_key = format!(
        "register:{}",
        client_ip(&req).unwrap_or_else(|| "unknown".into())
    );
    if state
        .login_rate_limiter
        .is_limited(&rate_key, 10, 10 * 60 * 1000)
    {
        return Ok(fail(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many registration attempts",
        ));
    }

    let Some(invite) = auth_service::get_valid_invite(&state.db.read, &body.invite_code).await?
    else {
        state.login_rate_limiter.record(&rate_key);
        return Ok(fail(
            StatusCode::BAD_REQUEST,
            "Invalid, expired, or already used invite code",
        ));
    };

    let claim_id = format!("pending_{}", uuid::Uuid::new_v4());
    if !users::claim_invite(&state.db.write, &invite.id, &claim_id).await? {
        state.login_rate_limiter.record(&rate_key);
        return Ok(fail(
            StatusCode::BAD_REQUEST,
            "Invalid, expired, or already used invite code",
        ));
    }

    match auth_service::create_user(
        &state.db.read,
        &state.db.write,
        &body.username,
        &body.password,
        &invite.role,
        false,
    )
    .await?
    {
        CreateUserOutcome::Failed(message) => {
            users::release_invite(&state.db.write, &invite.id).await?;
            state.login_rate_limiter.record(&rate_key);
            Ok(fail(StatusCode::BAD_REQUEST, message))
        }
        CreateUserOutcome::Created(user) => {
            users::finalize_invite(&state.db.write, &invite.id, &user.id).await?;
            state.login_rate_limiter.clear(&rate_key);
            let token = sign_session(&state, &user);
            let cookie = session::session_cookie(&token, session::is_secure_request(&req));
            Ok(session::json_with_cookie(
                StatusCode::OK,
                json!({ "success": true, "token": token, "user": PublicUser::from(&user) }),
                cookie,
            ))
        }
    }
}

async fn login(req: HttpRequest, body: web::Json<LoginBody>) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;

    let turnstile = auth_service::turnstile_config(&state.db.read, &state.config).await;
    if turnstile.enabled {
        let ip = client_ip(&req);
        if let Err(message) = auth_service::verify_turnstile(
            &state.http,
            &turnstile,
            body.turnstile_token.as_deref().unwrap_or(""),
            ip.as_deref(),
        )
        .await
        {
            return Ok(fail(StatusCode::FORBIDDEN, message));
        }
    }

    let ip = client_ip(&req).unwrap_or_else(|| "unknown".into());
    let rate_key = format!("{ip}:{}", body.username.trim().to_lowercase());
    let ip_rate_key = format!("ip:{ip}");

    if state
        .login_rate_limiter
        .is_limited(&rate_key, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS)
        || state
            .login_rate_limiter
            .is_limited(&ip_rate_key, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS)
    {
        return Ok(fail(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many login attempts. Please try again later.",
        ));
    }

    let username = auth_service::normalize_username(&body.username);
    let user = users::find_by_username(&state.db.read, &username).await?;

    let valid = match &user {
        Some(found) if found.is_active != 0 => {
            auth_service::verify_user_password(found, &body.password).await
        }
        _ => false,
    };

    let Some(user) = user.filter(|_| valid) else {
        state.login_rate_limiter.record(&rate_key);
        state.login_rate_limiter.record(&ip_rate_key);
        return Ok(fail(
            StatusCode::UNAUTHORIZED,
            "Invalid username or password",
        ));
    };

    state.login_rate_limiter.clear(&rate_key);
    state.login_rate_limiter.clear(&ip_rate_key);
    users::touch_last_login(&state.db.write, &user.id).await?;

    let token = sign_session(&state, &user);
    let cookie = session::session_cookie(&token, session::is_secure_request(&req));
    Ok(session::json_with_cookie(
        StatusCode::OK,
        json!({ "success": true, "token": token, "user": PublicUser::from(&user) }),
        cookie,
    ))
}

async fn me(req: HttpRequest) -> Result<HttpResponse, AppError> {
    match guards::session_user(&req).await {
        None => Ok(fail(StatusCode::UNAUTHORIZED, "Unauthorized")),
        Some(user) => Ok(HttpResponse::Ok().json(json!({
            "success": true,
            "user": PublicUser::from(&user),
        }))),
    }
}

async fn change_password(
    req: HttpRequest,
    body: web::Json<ChangePasswordBody>,
) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;
    let Some(user) = guards::session_user(&req).await else {
        return Ok(fail(StatusCode::UNAUTHORIZED, "Unauthorized"));
    };

    if !auth_service::verify_user_password(&user, &body.current_password).await {
        return Ok(fail(
            StatusCode::BAD_REQUEST,
            "Current password is incorrect",
        ));
    }

    match auth_service::update_user_password(
        &state.db.read,
        &state.db.write,
        &user.id,
        &body.new_password,
    )
    .await?
    {
        Err(message) => Ok(fail(StatusCode::BAD_REQUEST, message)),
        Ok(()) => {
            let updated = users::find_by_id(&state.db.read, &user.id)
                .await?
                .ok_or_else(|| AppError::internal("User disappeared"))?;
            let token = sign_session(&state, &updated);
            let cookie = session::session_cookie(&token, session::is_secure_request(&req));
            Ok(session::json_with_cookie(
                StatusCode::OK,
                json!({
                    "success": true,
                    "message": "Password updated successfully",
                    "token": token,
                }),
                cookie,
            ))
        }
    }
}

async fn logout_all(req: HttpRequest) -> Result<HttpResponse, AppError> {
    let state = guards::state(&req)?;
    let Some(user) = guards::session_user(&req).await else {
        return Ok(fail(StatusCode::UNAUTHORIZED, "Unauthorized"));
    };

    users::bump_token_version(&state.db.write, &user.id).await?;
    Ok(session::json_with_cleared_cookie(
        StatusCode::OK,
        json!({ "success": true, "message": "Signed out from all devices" }),
    ))
}

async fn logout() -> HttpResponse {
    session::json_with_cleared_cookie(StatusCode::OK, json!({ "success": true }))
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/api/auth")
            .route("/status", web::get().to(status))
            .route("/setup", web::post().to(setup))
            .route("/register", web::post().to(register))
            .route("/login", web::post().to(login))
            .route("/me", web::get().to(me))
            .route("/change-password", web::post().to(change_password))
            .route("/logout-all", web::post().to(logout_all))
            .route("/logout", web::post().to(logout)),
    );
}
