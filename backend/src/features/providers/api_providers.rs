//! `/api/api-providers` BandelBanget cards, ported from
//! `src/routes/api-providers.ts`.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::keys::repo as key_repo;
use crate::features::keys::service::generate_api_key_string;
use crate::features::providers::bandelbanget;
use crate::features::providers::repo as upstream_repo;
use crate::features::providers::service::{
    model_enabled, parse_upstream_key_entries, parse_upstream_models,
};
use crate::platform::db::models::{ApiKey, ClientKey, UpstreamKey};
use crate::platform::security::guards::{self, AuthContext};
use crate::platform::util::now_ms;

const UNAUTHORIZED: &str = "Unauthorized access to API Providers";

fn parse_optional_json(payload: &web::Bytes) -> Value {
    if payload.is_empty() {
        return json!({});
    }
    serde_json::from_slice(payload).unwrap_or_else(|_| json!({}))
}

fn card_base_url(row: &UpstreamKey) -> String {
    row.base_url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(bandelbanget::BASE_URL)
        .to_string()
}

async fn status(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;

    let (follow, input) = bandelbanget::ensure_providers(&state).await?;

    let follow_models = parse_upstream_models(follow.models.as_deref());
    let input_models = parse_upstream_models(input.models.as_deref());
    let follow_key_entries =
        parse_upstream_key_entries(follow.api_keys.as_deref(), &follow.api_key);
    let input_key_entries = parse_upstream_key_entries(input.api_keys.as_deref(), &input.api_key);
    let follow_client_keys = key_repo::list_follow_client_keys(&state.db.read).await?;

    let follow_enabled = follow_models
        .iter()
        .filter(|model| model_enabled(model))
        .count();
    let input_enabled = input_models
        .iter()
        .filter(|model| model_enabled(model))
        .count();

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "cards": {
            "followUpstream": {
                "id": follow.id,
                "name": follow.name,
                "baseUrl": card_base_url(&follow),
                "prefix": follow.prefix,
                "isActive": follow.is_active,
                "followUpstream": true,
                "mode": "follow_upstream",
                "models": follow_models,
                "totalModelsCount": follow_models.len(),
                "enabledModelsCount": follow_enabled,
                "activeKeysCount": follow_key_entries.iter().filter(|entry| entry.is_active).count(),
                "totalKeysCount": follow_key_entries.len(),
                "clientKeysUsingCount": follow_client_keys.len(),
            },
            "inputKey": {
                "id": input.id,
                "name": input.name,
                "baseUrl": card_base_url(&input),
                "prefix": input.prefix,
                "isActive": input.is_active,
                "followUpstream": false,
                "mode": "input_key",
                "models": input_models,
                "totalModelsCount": input_models.len(),
                "enabledModelsCount": input_enabled,
                "activeKeysCount": input_key_entries.iter().filter(|entry| entry.is_active).count(),
                "totalKeysCount": input_key_entries.len(),
            },
        },
    })))
}

async fn models(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;

    match bandelbanget::fetch_live_models(&state.http).await {
        Ok(models) => Ok(HttpResponse::Ok().json(json!({
            "success": true,
            "models": models,
            "count": models.len(),
        }))),
        Err(error) => Ok(HttpResponse::BadGateway().json(json!({
            "success": false,
            "error": error,
        }))),
    }
}

async fn sync(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;

    match bandelbanget::sync_follow_models(&state).await {
        Ok((models, total_count, enabled_count)) => Ok(HttpResponse::Ok().json(json!({
            "success": true,
            "message": format!(
                "Successfully synced {enabled_count} active models ({total_count} total) directly from BandelBanget!"
            ),
            "models": models,
            "totalCount": total_count,
            "enabledCount": enabled_count,
        }))),
        Err(error) => Ok(HttpResponse::InternalServerError().json(json!({
            "success": false,
            "error": error.message,
        }))),
    }
}

async fn test(
    req: HttpRequest,
    auth: AuthContext,
    payload: web::Bytes,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;
    let body = parse_optional_json(&payload);
    let key = body.get("key").and_then(Value::as_str);

    Ok(HttpResponse::Ok().json(bandelbanget::test_connection(&state.http, key).await))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ToggleBody {
    id: String,
    is_active: bool,
}

async fn toggle(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<ToggleBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;

    let Some(mut target) = upstream_repo::find_upstream(&state.db.read, &body.id).await? else {
        return Ok(HttpResponse::NotFound().json(json!({
            "success": false,
            "error": "Provider not found",
        })));
    };

    target.is_active = if body.is_active { 1 } else { 0 };
    target.updated_at = now_ms();
    upstream_repo::update_upstream_row(&state.db.write, &target).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "isActive": body.is_active,
    })))
}

async fn quick_key(
    req: HttpRequest,
    auth: AuthContext,
    payload: web::Bytes,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key(UNAUTHORIZED)?;
    let state = guards::state(&req)?;
    let body = parse_optional_json(&payload);

    let key_label = body
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("BandelBanget Follow Upstream")
        .to_string();

    let mut parent = key_repo::first_api_key(&state.db.read).await?;
    if parent.is_none() {
        let id = format!("ak_{}", uuid::Uuid::new_v4().simple());
        let row = ApiKey {
            id: id.clone(),
            name: "Default API Key".to_string(),
            key: generate_api_key_string(None),
            description: Some("Default Router Integration Key".to_string()),
            is_active: 1,
            created_at: now_ms(),
            last_used_at: None,
        };
        key_repo::insert_api_key(&state.db.write, &row).await?;
        parent = key_repo::find_api_key(&state.db.read, &id).await?;
    }

    let (follow, _input) = bandelbanget::ensure_providers(&state).await?;

    let id = format!("ck_{}", uuid::Uuid::new_v4().simple());
    let now = now_ms();

    let mut final_key = "bb-default".to_string();
    if key_repo::find_client_key_by_key(&state.db.read, &final_key)
        .await?
        .is_some()
    {
        let suffix: String = id.chars().skip(3).take(6).collect();
        final_key = format!("bb-follow-{suffix}");
    }

    let row = ClientKey {
        id: id.clone(),
        api_key_id: parent.map(|key| key.id),
        name: key_label.clone(),
        key: final_key.clone(),
        is_active: 1,
        rate_limit: None,
        token_limit: None,
        used_tokens: 0,
        allowed_providers: serde_json::to_string(&[follow.id]).unwrap_or_else(|_| "[]".to_string()),
        round_robin_providers: 1,
        is_follow_upstream: 1,
        created_at: now,
        last_used_at: None,
    };
    key_repo::insert_client_key(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "message": "Created Follow Upstream key successfully",
        "clientKey": {
            "id": id,
            "name": key_label,
            "key": final_key,
            "isFollowUpstream": true,
        },
    })))
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/api/api-providers")
            .route("/bandelbanget/status", web::get().to(status))
            .route("/bandelbanget/models", web::get().to(models))
            .route("/bandelbanget/sync", web::post().to(sync))
            .route("/bandelbanget/test", web::post().to(test))
            .route("/bandelbanget/toggle", web::post().to(toggle))
            .route("/bandelbanget/quick-key", web::post().to(quick_key)),
    );
}
