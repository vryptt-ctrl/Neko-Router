//! `/api/upstreams`: upstream provider management (list, detail, CRUD, key
//! pool operations, model discovery and connection tests).
//!
//! The business logic lives in `services/upstreams.rs` so the HTTP routes and
//! the MCP tools share one implementation.

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::providers::repo as upstreams;
use crate::features::providers::service::{
    active_count, add_upstream_keys, create_upstream, delete_upstream_by_id, delete_upstream_key,
    fetch_upstream_models, first_active_key, get_upstream, mask_key, masked, model_enabled,
    parse_raw_keys_input, parse_upstream, parse_upstream_key_entries, parse_upstream_models,
    patch_upstream, test_upstream as test_upstream_service, AddKeysInput, AddKeysOutcome,
    CreateUpstreamInput, CreateUpstreamOutcome, DeleteKeyOutcome, FetchModelsOutcome,
    KeyEntryInput, MaskedKeyEntry, PatchUpstreamInput, PatchUpstreamOutcome, TestUpstreamOutcome,
    UpstreamKeyEntry,
};
use crate::platform::security::guards::{self, AuthContext};
use crate::platform::util::now_ms;

async fn list(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;

    let rows = upstreams::list_upstreams(&state.db.read).await?;
    let mut items = Vec::with_capacity(rows.len());

    for item in rows {
        let parsed = parse_upstream(&item);
        let enabled_models = parsed
            .models
            .iter()
            .filter(|model| model_enabled(model))
            .count();
        let masked_entries: Vec<MaskedKeyEntry> =
            parsed.entries.iter().map(MaskedKeyEntry::from).collect();

        items.push(json!({
            "id": item.id,
            "provider": item.provider,
            "name": item.name,
            "prefix": item.prefix,
            "baseUrl": item.base_url,
            "isActive": item.is_active,
            "roundRobin": item.round_robin != 0,
            "weight": item.weight,
            "createdAt": item.created_at,
            "updatedAt": item.updated_at,
            "apiKey": if parsed.is_follow { String::new() } else { parsed.first_key.clone() },
            "apiKeys": parsed.entries.iter().map(|entry| entry.key.clone()).collect::<Vec<_>>(),
            "keyEntries": masked_entries,
            "totalKeysCount": parsed.entries.len(),
            "activeKeysCount": parsed.active_indexes.len(),
            "maskedKey": if parsed.is_follow { String::new() } else { mask_key(&parsed.first_key) },
            "maskedKeys": parsed.entries.iter().map(|entry| mask_key(&entry.key)).collect::<Vec<_>>(),
            "models": parsed.models,
            "totalModelsCount": parsed.models.len(),
            "enabledModelsCount": enabled_models,
            "followUpstream": parsed.is_follow,
        }));
    }

    Ok(HttpResponse::Ok().json(json!({ "upstreams": items })))
}

async fn detail(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;

    let Some(item) = get_upstream(&state.db, &path.into_inner()).await? else {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "Upstream key not found" })));
    };

    let parsed = parse_upstream(&item);
    Ok(HttpResponse::Ok().json(json!({
        "upstream": {
            "id": item.id,
            "provider": item.provider,
            "name": item.name,
            "prefix": item.prefix,
            "baseUrl": item.base_url,
            "isActive": item.is_active,
            "roundRobin": item.round_robin != 0,
            "weight": item.weight,
            "followUpstream": parsed.is_follow,
            "createdAt": item.created_at,
            "updatedAt": item.updated_at,
            "apiKey": if parsed.is_follow { String::new() } else { parsed.first_key.clone() },
            "apiKeys": parsed.entries.iter().map(|entry| entry.key.clone()).collect::<Vec<_>>(),
            "keyEntries": parsed.entries,
            "totalKeysCount": parsed.entries.len(),
            "activeKeysCount": parsed.active_indexes.len(),
            "models": parsed.models,
        }
    })))
}

async fn create(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<CreateUpstreamInput>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;

    match create_upstream(&state.db, body.into_inner()).await? {
        CreateUpstreamOutcome::MissingKey => Ok(HttpResponse::BadRequest()
            .json(json!({ "error": "At least one API Key must be provided" }))),
        CreateUpstreamOutcome::Success(created) => {
            let created = *created;
            Ok(HttpResponse::Ok().json(json!({
                "success": true,
                "upstream": {
                    "id": created.row.id,
                    "provider": created.row.provider,
                    "name": created.row.name,
                    "prefix": created.row.prefix,
                    "apiKey": created.api_key,
                    "apiKeys": created.entries.iter().map(|entry| entry.key.clone()).collect::<Vec<_>>(),
                    "keyEntries": created.entries,
                    "baseUrl": created.row.base_url,
                    "isActive": 1,
                    "roundRobin": created.row.round_robin != 0,
                    "weight": created.row.weight,
                    "followUpstream": created.is_follow,
                },
            })))
        }
    }
}

async fn patch(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<PatchUpstreamInput>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;

    match patch_upstream(&state.db, &path.into_inner(), body.into_inner()).await? {
        PatchUpstreamOutcome::NotFound => {
            Ok(HttpResponse::NotFound().json(json!({ "error": "Upstream not found" })))
        }
        PatchUpstreamOutcome::Success(_) => Ok(HttpResponse::Ok().json(json!({ "success": true }))),
    }
}

async fn delete(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;

    if !delete_upstream_by_id(&state.db, &path.into_inner()).await? {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "Upstream key not found" })));
    }

    Ok(HttpResponse::Ok().json(json!({ "success": true })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ToggleModelsBody {
    model_id: Option<String>,
    enabled: Option<bool>,
    enable_all: Option<bool>,
    disable_all: Option<bool>,
}

async fn toggle_models(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<ToggleModelsBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(mut row) = upstreams::find_upstream(&state.db.read, &id).await? else {
        return Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" })));
    };

    let mut models = parse_upstream_models(row.models.as_deref());

    if body.enable_all == Some(true) {
        for model in &mut models {
            if let Value::Object(object) = model {
                object.insert("enabled".into(), json!(true));
            }
        }
    } else if body.disable_all == Some(true) {
        for model in &mut models {
            if let Value::Object(object) = model {
                object.insert("enabled".into(), json!(false));
            }
        }
    } else if let Some(model_id) = &body.model_id {
        for model in &mut models {
            let is_target = model.get("id").and_then(Value::as_str) == Some(model_id.as_str());
            if is_target {
                let next = body.enabled.unwrap_or(!model_enabled(model));
                if let Value::Object(object) = model {
                    object.insert("enabled".into(), json!(next));
                }
            }
        }
    }

    row.models = Some(serde_json::to_string(&models).unwrap_or_else(|_| "[]".to_string()));
    row.updated_at = now_ms();
    upstreams::update_upstream_row(&state.db.write, &row).await?;

    let enabled_count = models.iter().filter(|model| model_enabled(model)).count();
    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "models": models,
        "enabledCount": enabled_count,
    })))
}

async fn add_keys(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<AddKeysInput>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;

    match add_upstream_keys(&state.db, &path.into_inner(), body.into_inner()).await? {
        AddKeysOutcome::Success(payload) => Ok(HttpResponse::Ok().json(payload)),
        AddKeysOutcome::NotFound => Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" }))),
        AddKeysOutcome::FollowUpstream => Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "Follow Upstream is a zero-key pass-through provider and cannot accept API keys.",
        }))),
        AddKeysOutcome::NoValidKeys => Ok(HttpResponse::BadRequest()
            .json(json!({ "success": false, "error": "No valid keys provided to add" }))),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportKeysBody {
    raw_keys: Option<String>,
    keys: Option<Vec<String>>,
    key_entries: Option<Vec<KeyEntryInput>>,
    name_prefix: Option<String>,
    default_active: Option<bool>,
    skip_duplicates: Option<bool>,
}

async fn import_keys(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<ImportKeysBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(mut row) = upstreams::find_upstream(&state.db.read, &id).await? else {
        return Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" })));
    };
    if row.follow_upstream != 0 {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "Follow Upstream is a zero-key pass-through provider and cannot accept API keys.",
        })));
    }

    let existing = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
    let existing_set: std::collections::HashSet<String> =
        existing.iter().map(|entry| entry.key.clone()).collect();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();

    let default_active = body.default_active != Some(false);
    let skip_duplicates = body.skip_duplicates != Some(false);
    let name_prefix = body
        .name_prefix
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("API Key");

    let mut candidates: Vec<(String, String, bool)> = Vec::new();

    if let Some(raw) = body
        .raw_keys
        .as_deref()
        .filter(|raw| !raw.trim().is_empty())
    {
        for (name, key) in parse_raw_keys_input(raw, name_prefix, existing.len() as i64 + 1) {
            candidates.push((name, key, default_active));
        }
    }
    if let Some(keys) = &body.keys {
        for key in keys
            .iter()
            .map(|key| key.trim())
            .filter(|key| !key.is_empty())
        {
            candidates.push((
                format!("{name_prefix} #{}", existing.len() + candidates.len() + 1),
                key.to_string(),
                default_active,
            ));
        }
    }
    if let Some(entries) = &body.key_entries {
        for entry in entries {
            let Some(key) = entry
                .key
                .as_deref()
                .map(str::trim)
                .filter(|key| !key.is_empty())
            else {
                continue;
            };
            candidates.push((
                entry
                    .name
                    .as_deref()
                    .map(str::trim)
                    .filter(|name| !name.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| {
                        format!("{name_prefix} #{}", existing.len() + candidates.len() + 1)
                    }),
                key.to_string(),
                entry.is_active.unwrap_or(default_active),
            ));
        }
    }

    if candidates.is_empty() {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "No valid API keys detected in import payload",
        })));
    }

    let now = now_ms();
    let mut to_add: Vec<UpstreamKeyEntry> = Vec::new();
    let mut duplicates_skipped = 0usize;

    for (index, (name, key, is_active)) in candidates.into_iter().enumerate() {
        if skip_duplicates && (existing_set.contains(&key) || seen.contains(&key)) {
            duplicates_skipped += 1;
            continue;
        }
        seen.insert(key.clone());
        to_add.push(UpstreamKeyEntry {
            id: crate::features::providers::service::new_key_id(now, index),
            name,
            key,
            is_active,
            created_at: Some(now),
            refresh_token: None,
            expires_at: None,
        });
    }

    if to_add.is_empty() {
        return Ok(HttpResponse::Ok().json(json!({
            "success": true,
            "importedCount": 0,
            "duplicatesSkipped": duplicates_skipped,
            "message": "All provided keys already exist in the connection pool.",
            "totalKeysCount": existing.len(),
            "activeKeysCount": active_count(&existing),
            "keyEntries": masked(&existing),
        })));
    }

    let imported = to_add.len();
    let mut merged = existing;
    merged.extend(to_add);

    row.api_key = first_active_key(&merged);
    row.api_keys = Some(serde_json::to_string(&merged).unwrap_or_else(|_| "[]".to_string()));
    row.updated_at = now;
    upstreams::update_upstream_row(&state.db.write, &row).await?;

    let suffix = if duplicates_skipped > 0 {
        format!(" ({duplicates_skipped} duplicates skipped)")
    } else {
        String::new()
    };
    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "importedCount": imported,
        "duplicatesSkipped": duplicates_skipped,
        "message": format!("Successfully imported {imported} key{}{suffix}", if imported > 1 { "s" } else { "" }),
        "totalKeysCount": merged.len(),
        "activeKeysCount": active_count(&merged),
        "keyEntries": masked(&merged),
    })))
}

async fn delete_key(
    req: HttpRequest,
    path: web::Path<(String, String)>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;
    let (id, key_id) = path.into_inner();

    match delete_upstream_key(&state.db, &id, &key_id).await? {
        DeleteKeyOutcome::Success(payload) => Ok(HttpResponse::Ok().json(payload)),
        DeleteKeyOutcome::NotFound => Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" }))),
        DeleteKeyOutcome::KeyNotFound => Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Key not found in pool" }))),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct KeyIdsBody {
    key_ids: Vec<String>,
}

async fn delete_keys_batch(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<KeyIdsBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(mut row) = upstreams::find_upstream(&state.db.read, &id).await? else {
        return Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" })));
    };

    let to_delete: std::collections::HashSet<&String> = body.key_ids.iter().collect();
    if to_delete.is_empty() {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "No key IDs specified for deletion",
        })));
    }

    let entries = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
    let remaining: Vec<UpstreamKeyEntry> = entries
        .iter()
        .filter(|entry| !to_delete.contains(&entry.id))
        .cloned()
        .collect();
    let deleted_count = entries.len() - remaining.len();

    row.api_key = first_active_key(&remaining);
    row.api_keys = Some(serde_json::to_string(&remaining).unwrap_or_else(|_| "[]".to_string()));
    row.updated_at = now_ms();
    upstreams::update_upstream_row(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "deletedCount": deleted_count,
        "message": format!("Successfully deleted {deleted_count} key(s)"),
        "totalKeysCount": remaining.len(),
        "activeKeysCount": active_count(&remaining),
        "keyEntries": masked(&remaining),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ToggleAllBody {
    enable_all: Option<bool>,
    disable_all: Option<bool>,
}

async fn toggle_all_keys(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<ToggleAllBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(mut row) = upstreams::find_upstream(&state.db.read, &id).await? else {
        return Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" })));
    };

    let mut entries = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
    if body.enable_all == Some(true) {
        for entry in &mut entries {
            entry.is_active = true;
        }
    } else if body.disable_all == Some(true) {
        for entry in &mut entries {
            entry.is_active = false;
        }
    }

    row.api_key = first_active_key(&entries);
    row.api_keys = Some(serde_json::to_string(&entries).unwrap_or_else(|_| "[]".to_string()));
    row.updated_at = now_ms();
    upstreams::update_upstream_row(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "totalKeysCount": entries.len(),
        "activeKeysCount": active_count(&entries),
        "keyEntries": masked(&entries),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ToggleKeyBody {
    key_id: String,
    is_active: Option<bool>,
}

async fn toggle_key(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<ToggleKeyBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(mut row) = upstreams::find_upstream(&state.db.read, &id).await? else {
        return Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" })));
    };

    let mut entries = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
    let Some(target) = entries.iter_mut().find(|entry| entry.id == body.key_id) else {
        return Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Key not found in pool" })));
    };

    let new_active = body.is_active.unwrap_or(!target.is_active);
    target.is_active = new_active;

    row.api_key = first_active_key(&entries);
    row.api_keys = Some(serde_json::to_string(&entries).unwrap_or_else(|_| "[]".to_string()));
    row.updated_at = now_ms();
    upstreams::update_upstream_row(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "keyId": body.key_id,
        "isActive": new_active,
        "keyEntries": masked(&entries),
        "totalKeysCount": entries.len(),
        "activeKeysCount": active_count(&entries),
    })))
}

async fn fetch_models(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;

    match fetch_upstream_models(&state.db, &state.http, &path.into_inner()).await? {
        FetchModelsOutcome::NotFound => Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" }))),
        FetchModelsOutcome::NoKey => Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "No API key configured for this upstream",
        }))),
        FetchModelsOutcome::Failed(error) => {
            Ok(HttpResponse::Ok().json(json!({ "success": false, "error": error })))
        }
        FetchModelsOutcome::Success(models) => {
            let enabled_count = models.iter().filter(|model| model_enabled(model)).count();
            Ok(HttpResponse::Ok().json(json!({
                "success": true,
                "models": models,
                "count": models.len(),
                "enabledCount": enabled_count,
            })))
        }
    }
}

async fn test_upstream(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;

    match test_upstream_service(&state.db, &state.http, &path.into_inner(), None).await? {
        TestUpstreamOutcome::NotFound => Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" }))),
        TestUpstreamOutcome::NoKey => Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "No API key configured or active for this upstream",
        }))),
        TestUpstreamOutcome::KeyNotFound => Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Key not found in pool" }))),
        TestUpstreamOutcome::Success(tested) => Ok(HttpResponse::Ok().json(tested.result)),
    }
}

async fn test_upstream_key(
    req: HttpRequest,
    path: web::Path<(String, String)>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;
    let (id, key_id) = path.into_inner();

    match test_upstream_service(&state.db, &state.http, &id, Some(&key_id)).await? {
        TestUpstreamOutcome::NotFound => Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" }))),
        TestUpstreamOutcome::KeyNotFound => Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Key not found in pool" }))),
        TestUpstreamOutcome::NoKey => Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "No API key configured or active for this upstream",
        }))),
        TestUpstreamOutcome::Success(tested) => {
            let mut object = tested.result.as_object().cloned().unwrap_or_default();
            object.insert("keyId".into(), json!(tested.key_id.unwrap_or_default()));
            object.insert("keyName".into(), json!(tested.key_name.unwrap_or_default()));
            Ok(HttpResponse::Ok().json(Value::Object(object)))
        }
    }
}

async fn test_all_upstream_keys(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;

    let Some(row) = upstreams::find_upstream(&state.db.read, &path.into_inner()).await? else {
        return Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" })));
    };

    let entries = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
    let mut results = Vec::new();
    let mut any_success = false;

    for entry in entries {
        let result = crate::features::providers::service::test_single_key(
            &state.http,
            &row.provider,
            row.base_url.as_deref(),
            &entry.key,
        )
        .await;
        any_success |= result
            .get("success")
            .and_then(Value::as_bool)
            .unwrap_or(false);

        let mut object = serde_json::Map::new();
        object.insert("id".into(), json!(entry.id));
        object.insert("name".into(), json!(entry.name));
        object.insert("maskedKey".into(), json!(mask_key(&entry.key)));
        object.insert("isActive".into(), json!(entry.is_active));
        if let Value::Object(result) = result {
            object.extend(result);
        }
        results.push(Value::Object(object));
    }

    Ok(HttpResponse::Ok().json(json!({
        "success": any_success,
        "results": results,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TestKeyBody {
    provider: String,
    base_url: Option<Value>,
    api_key: String,
}

async fn test_key(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<TestKeyBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;

    if body.provider != "openai" && body.provider != "anthropic" {
        return Ok(HttpResponse::BadRequest()
            .json(json!({ "success": false, "error": "Invalid provider" })));
    }

    let base_url = body.base_url.as_ref().and_then(Value::as_str);
    let result = crate::features::providers::service::test_single_key(
        &state.http,
        &body.provider,
        base_url,
        &body.api_key,
    )
    .await;
    Ok(HttpResponse::Ok().json(result))
}

pub fn configure(cfg: &mut web::ServiceConfig) {
    cfg.service(
        web::scope("/api/upstreams")
            .route("", web::get().to(list))
            .route("", web::post().to(create))
            .route("/test-key", web::post().to(test_key))
            .route("/{id}/fetch-models", web::post().to(fetch_models))
            .route("/{id}/test", web::post().to(test_upstream))
            .route("/{id}/test-all", web::post().to(test_all_upstream_keys))
            .route(
                "/{id}/keys/{key_id}/test",
                web::post().to(test_upstream_key),
            )
            .route("/{id}", web::get().to(detail))
            .route("/{id}", web::patch().to(patch))
            .route("/{id}", web::delete().to(delete))
            .route("/{id}/models/toggle", web::post().to(toggle_models))
            .route("/{id}/keys", web::post().to(add_keys))
            .route("/{id}/keys/import", web::post().to(import_keys))
            .route("/{id}/keys/delete-batch", web::post().to(delete_keys_batch))
            .route("/{id}/keys/toggle-all", web::post().to(toggle_all_keys))
            .route("/{id}/keys/toggle", web::post().to(toggle_key))
            .route("/{id}/keys/{key_id}", web::delete().to(delete_key)),
    );
}
