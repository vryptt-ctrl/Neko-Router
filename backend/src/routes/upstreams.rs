//! `/api/upstreams` (read-only phase 1 subset: list and detail).
//!
//! The Bun version lazily fetches live models from BandelBanget when a
//! provider has none configured. That network side effect is deferred until
//! the tools/upstream services are ported.

use std::collections::HashMap;

use actix_web::{web, HttpRequest, HttpResponse};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::auth::guards::{self, AuthContext};
use crate::db::models::UpstreamKey;
use crate::db::repo::upstreams;
use crate::error::AppError;
use crate::services::upstreams::{
    generate_random_alias, mask_key, model_enabled, parse_raw_keys_input,
    parse_upstream_key_entries, parse_upstream_models, MaskedKeyEntry, UpstreamKeyEntry,
};
use crate::util::now_ms;

struct ParsedUpstream {
    is_follow: bool,
    entries: Vec<crate::services::upstreams::UpstreamKeyEntry>,
    active_indexes: Vec<usize>,
    models: Vec<serde_json::Value>,
    first_key: String,
}

fn parse(item: &UpstreamKey) -> ParsedUpstream {
    let is_follow = item.follow_upstream != 0;
    let entries = if is_follow {
        Vec::new()
    } else {
        parse_upstream_key_entries(item.api_keys.as_deref(), &item.api_key)
    };
    let active_indexes: Vec<usize> = entries
        .iter()
        .enumerate()
        .filter(|(_, entry)| entry.is_active)
        .map(|(index, _)| index)
        .collect();
    let models = parse_upstream_models(item.models.as_deref());
    let first_key = active_indexes
        .first()
        .and_then(|index| entries.get(*index))
        .map(|entry| entry.key.clone())
        .or_else(|| entries.first().map(|entry| entry.key.clone()))
        .unwrap_or_else(|| item.api_key.clone());

    ParsedUpstream {
        is_follow,
        entries,
        active_indexes,
        models,
        first_key,
    }
}

async fn list(req: HttpRequest, auth: AuthContext) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;

    let rows = upstreams::list_upstreams(&state.db.read).await?;
    let mut items = Vec::with_capacity(rows.len());

    for item in rows {
        let parsed = parse(&item);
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

    let Some(item) = upstreams::find_upstream(&state.db.read, &path.into_inner()).await? else {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "Upstream key not found" })));
    };

    let parsed = parse(&item);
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct KeyEntryInput {
    id: Option<String>,
    name: Option<String>,
    key: Option<String>,
    is_active: Option<bool>,
    created_at: Option<i64>,
    refresh_token: Option<String>,
    expires_at: Option<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateUpstreamBody {
    provider: String,
    name: String,
    prefix: Option<Value>,
    api_key: Option<String>,
    api_keys: Option<Vec<String>>,
    raw_keys: Option<String>,
    key_entries: Option<Vec<KeyEntryInput>>,
    base_url: Option<String>,
    weight: Option<f64>,
    round_robin: Option<bool>,
    follow_upstream: Option<bool>,
    models: Option<Vec<Value>>,
    id: Option<String>,
}

fn nullable_string(value: &Option<Value>, trim: bool) -> Option<String> {
    match value {
        Some(Value::String(text)) => {
            let text = if trim { text.trim() } else { text.as_str() };
            if text.is_empty() {
                None
            } else {
                Some(text.to_string())
            }
        }
        _ => None,
    }
}

fn entries_from_strings(values: &[String], now: i64) -> Vec<UpstreamKeyEntry> {
    values
        .iter()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .enumerate()
        .map(|(index, key)| UpstreamKeyEntry {
            id: format!("key_{now}_{index}"),
            name: format!("API Key #{}", index + 1),
            key,
            is_active: true,
            created_at: Some(now),
            refresh_token: None,
            expires_at: None,
        })
        .collect()
}

async fn create(
    req: HttpRequest,
    auth: AuthContext,
    body: web::Json<CreateUpstreamBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;
    let now = now_ms();

    let is_follow = body.follow_upstream.unwrap_or(false);
    let mut normalized: Vec<UpstreamKeyEntry> = Vec::new();

    let key_entries = body.key_entries.as_deref().unwrap_or(&[]);
    if !key_entries.is_empty() {
        for (index, entry) in key_entries.iter().enumerate() {
            let Some(key) = entry
                .key
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
            else {
                continue;
            };
            normalized.push(UpstreamKeyEntry {
                id: entry
                    .id
                    .clone()
                    .unwrap_or_else(|| format!("key_{now}_{index}")),
                name: entry
                    .name
                    .as_deref()
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| format!("API Key #{}", index + 1)),
                key: key.to_string(),
                is_active: entry.is_active != Some(false),
                created_at: Some(now),
                refresh_token: entry.refresh_token.clone(),
                expires_at: entry.expires_at,
            });
        }
    } else if let Some(raw) = body
        .raw_keys
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        normalized = parse_raw_keys_input(raw, "API Key", 1)
            .into_iter()
            .enumerate()
            .map(|(index, (name, key))| UpstreamKeyEntry {
                id: format!("key_{now}_{index}"),
                name,
                key,
                is_active: true,
                created_at: Some(now),
                refresh_token: None,
                expires_at: None,
            })
            .collect();
    } else if let Some(api_keys) = body.api_keys.as_deref().filter(|list| !list.is_empty()) {
        normalized = entries_from_strings(api_keys, now);
    } else if let Some(api_key) = body
        .api_key
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        let values: Vec<String> = api_key
            .split(['\n', ','])
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .collect();
        normalized = entries_from_strings(&values, now);
    }

    if normalized.is_empty() && !is_follow {
        return Ok(HttpResponse::BadRequest()
            .json(json!({ "error": "At least one API Key must be provided" })));
    }

    let id = body
        .id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("up_{}", uuid::Uuid::new_v4().simple()));

    let name = {
        let trimmed = body.name.trim();
        if trimmed.is_empty() {
            generate_random_alias()
        } else {
            trimmed.to_string()
        }
    };

    let initial_models = body.models.clone().unwrap_or_default();
    let first_active = normalized.iter().find(|entry| entry.is_active);
    let api_key = if is_follow {
        String::new()
    } else {
        first_active
            .map(|entry| entry.key.clone())
            .or_else(|| normalized.first().map(|entry| entry.key.clone()))
            .unwrap_or_default()
    };

    let row = UpstreamKey {
        id: id.clone(),
        provider: body.provider.clone(),
        name: name.clone(),
        prefix: nullable_string(&body.prefix, true),
        api_key: api_key.clone(),
        api_keys: Some(serde_json::to_string(&normalized).unwrap_or_else(|_| "[]".to_string())),
        models: Some(serde_json::to_string(&initial_models).unwrap_or_else(|_| "[]".to_string())),
        base_url: body
            .base_url
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string),
        is_active: 1,
        round_robin: if is_follow {
            0
        } else if body.round_robin != Some(false) {
            1
        } else {
            0
        },
        weight: body.weight.map(|value| value as i64).unwrap_or(1),
        follow_upstream: if is_follow { 1 } else { 0 },
        created_at: now,
        updated_at: now,
    };
    upstreams::insert_upstream(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "upstream": {
            "id": id,
            "provider": row.provider,
            "name": name,
            "prefix": row.prefix,
            "apiKey": api_key,
            "apiKeys": normalized.iter().map(|entry| entry.key.clone()).collect::<Vec<_>>(),
            "keyEntries": normalized,
            "baseUrl": row.base_url,
            "isActive": 1,
            "roundRobin": row.round_robin != 0,
            "weight": row.weight,
            "followUpstream": is_follow,
        },
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PatchUpstreamBody {
    provider: Option<String>,
    name: Option<String>,
    prefix: Option<Value>,
    api_key: Option<String>,
    api_keys: Option<Vec<String>>,
    raw_keys: Option<String>,
    key_entries: Option<Vec<KeyEntryInput>>,
    base_url: Option<Value>,
    is_active: Option<bool>,
    round_robin: Option<bool>,
    weight: Option<f64>,
    follow_upstream: Option<bool>,
    models: Option<Vec<Value>>,
}

async fn patch(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<PatchUpstreamBody>,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    let Some(mut row) = upstreams::find_upstream(&state.db.read, &id).await? else {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "Upstream not found" })));
    };

    let now = now_ms();
    row.updated_at = now;

    if let Some(name) = &body.name {
        row.name = name.trim().to_string();
    }
    if let Some(prefix) = &body.prefix {
        row.prefix = nullable_string(&Some(prefix.clone()), true);
    }
    if let Some(provider) = &body.provider {
        row.provider = provider.clone();
    }
    if let Some(base_url) = &body.base_url {
        row.base_url = nullable_string(&Some(base_url.clone()), true);
    }
    if let Some(is_active) = body.is_active {
        row.is_active = if is_active { 1 } else { 0 };
    }
    if let Some(round_robin) = body.round_robin {
        row.round_robin = if round_robin { 1 } else { 0 };
    }
    if let Some(weight) = body.weight {
        row.weight = weight.max(1.0) as i64;
    }
    if let Some(follow) = body.follow_upstream {
        row.follow_upstream = if follow { 1 } else { 0 };
    }

    if let Some(key_entries) = &body.key_entries {
        let parsed = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
        let existing: HashMap<String, UpstreamKeyEntry> = parsed
            .into_iter()
            .map(|entry| (entry.id.clone(), entry))
            .collect();

        let mut normalized = Vec::new();
        for (index, item) in key_entries.iter().enumerate() {
            let current = item.id.as_ref().and_then(|id| existing.get(id));
            let actual_key = item
                .key
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
                .or_else(|| current.map(|entry| entry.key.clone()));
            let Some(actual_key) = actual_key else {
                continue;
            };

            normalized.push(UpstreamKeyEntry {
                id: item
                    .id
                    .clone()
                    .unwrap_or_else(|| format!("key_{now}_{index}")),
                name: item
                    .name
                    .as_deref()
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .map(str::to_string)
                    .or_else(|| current.map(|entry| entry.name.clone()))
                    .unwrap_or_else(|| format!("API Key #{}", index + 1)),
                key: actual_key,
                is_active: item
                    .is_active
                    .unwrap_or_else(|| current.map(|entry| entry.is_active).unwrap_or(true)),
                created_at: item
                    .created_at
                    .or_else(|| current.and_then(|entry| entry.created_at))
                    .or(Some(now)),
                refresh_token: item
                    .refresh_token
                    .clone()
                    .or_else(|| current.and_then(|entry| entry.refresh_token.clone())),
                expires_at: item
                    .expires_at
                    .or_else(|| current.and_then(|entry| entry.expires_at)),
            });
        }

        if !normalized.is_empty() {
            row.api_keys =
                Some(serde_json::to_string(&normalized).unwrap_or_else(|_| "[]".to_string()));
            row.api_key = normalized
                .iter()
                .find(|entry| entry.is_active)
                .or_else(|| normalized.first())
                .map(|entry| entry.key.clone())
                .unwrap_or_default();
        }
    } else if let Some(raw) = body
        .raw_keys
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        let parsed = parse_raw_keys_input(raw, "API Key", 1);
        if !parsed.is_empty() {
            let normalized: Vec<UpstreamKeyEntry> = parsed
                .into_iter()
                .enumerate()
                .map(|(index, (name, key))| UpstreamKeyEntry {
                    id: format!("key_{now}_{index}"),
                    name,
                    key,
                    is_active: true,
                    created_at: Some(now),
                    refresh_token: None,
                    expires_at: None,
                })
                .collect();
            row.api_keys =
                Some(serde_json::to_string(&normalized).unwrap_or_else(|_| "[]".to_string()));
            row.api_key = normalized
                .first()
                .map(|entry| entry.key.clone())
                .unwrap_or_default();
        }
    } else if let Some(api_keys) = &body.api_keys {
        let normalized = entries_from_strings(api_keys, now);
        if !normalized.is_empty() {
            row.api_keys =
                Some(serde_json::to_string(&normalized).unwrap_or_else(|_| "[]".to_string()));
            row.api_key = normalized
                .first()
                .map(|entry| entry.key.clone())
                .unwrap_or_default();
        }
    } else if let Some(api_key) = body
        .api_key
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        let values: Vec<String> = api_key
            .split(['\n', ','])
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .collect();
        let normalized = entries_from_strings(&values, now);
        if !normalized.is_empty() {
            row.api_keys =
                Some(serde_json::to_string(&normalized).unwrap_or_else(|_| "[]".to_string()));
            row.api_key = normalized
                .first()
                .map(|entry| entry.key.clone())
                .unwrap_or_default();
        }
    }

    if let Some(models) = &body.models {
        row.models = Some(serde_json::to_string(models).unwrap_or_else(|_| "[]".to_string()));
    }

    upstreams::update_upstream_row(&state.db.write, &row).await?;
    Ok(HttpResponse::Ok().json(json!({ "success": true })))
}

async fn delete(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;
    let id = path.into_inner();

    if upstreams::find_upstream(&state.db.read, &id)
        .await?
        .is_none()
    {
        return Ok(HttpResponse::NotFound().json(json!({ "error": "Upstream key not found" })));
    }

    upstreams::delete_upstream(&state.db.write, &id).await?;
    Ok(HttpResponse::Ok().json(json!({ "success": true })))
}

fn masked(entries: &[UpstreamKeyEntry]) -> Vec<MaskedKeyEntry> {
    entries.iter().map(MaskedKeyEntry::from).collect()
}

fn active_count(entries: &[UpstreamKeyEntry]) -> usize {
    entries.iter().filter(|entry| entry.is_active).count()
}

fn first_active_key(entries: &[UpstreamKeyEntry]) -> String {
    entries
        .iter()
        .find(|entry| entry.is_active)
        .or_else(|| entries.first())
        .map(|entry| entry.key.clone())
        .unwrap_or_default()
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddKeysBody {
    key: Option<String>,
    name: Option<String>,
    is_active: Option<bool>,
    keys: Option<Vec<String>>,
    raw_keys: Option<String>,
    key_entries: Option<Vec<KeyEntryInput>>,
}

async fn add_keys(
    req: HttpRequest,
    path: web::Path<String>,
    auth: AuthContext,
    body: web::Json<AddKeysBody>,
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
    let mut new_entries: Vec<UpstreamKeyEntry> = Vec::new();
    let now = now_ms();
    let default_active = body.is_active != Some(false);

    if let Some(key) = body
        .key
        .as_deref()
        .map(str::trim)
        .filter(|key| !key.is_empty())
    {
        new_entries.push(UpstreamKeyEntry {
            id: crate::services::upstreams::new_key_id(now, 0),
            name: body
                .name
                .as_deref()
                .map(str::trim)
                .filter(|name| !name.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("API Key #{}", existing.len() + 1)),
            key: key.to_string(),
            is_active: default_active,
            created_at: Some(now),
            refresh_token: None,
            expires_at: None,
        });
    }

    if let Some(keys) = &body.keys {
        for (index, key) in keys
            .iter()
            .map(|key| key.trim())
            .filter(|key| !key.is_empty())
            .enumerate()
        {
            new_entries.push(UpstreamKeyEntry {
                id: crate::services::upstreams::new_key_id(now, index),
                name: body
                    .name
                    .as_deref()
                    .map(|name| format!("{} #{}", name.trim(), index + 1))
                    .unwrap_or_else(|| {
                        format!("API Key #{}", existing.len() + new_entries.len() + 1)
                    }),
                key: key.to_string(),
                is_active: default_active,
                created_at: Some(now),
                refresh_token: None,
                expires_at: None,
            });
        }
    }

    if let Some(raw) = body
        .raw_keys
        .as_deref()
        .filter(|raw| !raw.trim().is_empty())
    {
        let prefix = body
            .name
            .as_deref()
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .unwrap_or("API Key");
        for (index, (_name, key)) in parse_raw_keys_input(raw, prefix, existing.len() as i64 + 1)
            .into_iter()
            .enumerate()
        {
            new_entries.push(UpstreamKeyEntry {
                id: crate::services::upstreams::new_key_id(now, index),
                name: _name,
                key,
                is_active: default_active,
                created_at: Some(now),
                refresh_token: None,
                expires_at: None,
            });
        }
    }

    if let Some(entries) = &body.key_entries {
        for (index, entry) in entries.iter().enumerate() {
            let Some(key) = entry
                .key
                .as_deref()
                .map(str::trim)
                .filter(|key| !key.is_empty())
            else {
                continue;
            };
            new_entries.push(UpstreamKeyEntry {
                id: entry
                    .id
                    .clone()
                    .unwrap_or_else(|| crate::services::upstreams::new_key_id(now, index)),
                name: entry
                    .name
                    .as_deref()
                    .map(str::trim)
                    .filter(|name| !name.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| {
                        format!("API Key #{}", existing.len() + new_entries.len() + 1)
                    }),
                key: key.to_string(),
                is_active: entry.is_active != Some(false),
                created_at: Some(now),
                refresh_token: None,
                expires_at: None,
            });
        }
    }

    if new_entries.is_empty() {
        return Ok(HttpResponse::BadRequest()
            .json(json!({ "success": false, "error": "No valid keys provided to add" })));
    }

    let mut merged = existing;
    merged.extend(new_entries.iter().cloned());

    row.api_key = first_active_key(&merged);
    row.api_keys = Some(serde_json::to_string(&merged).unwrap_or_else(|_| "[]".to_string()));
    row.updated_at = now;
    upstreams::update_upstream_row(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "addedCount": new_entries.len(),
        "totalKeysCount": merged.len(),
        "activeKeysCount": active_count(&merged),
        "keyEntries": masked(&merged),
    })))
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
            id: crate::services::upstreams::new_key_id(now, index),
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

    let Some(mut row) = upstreams::find_upstream(&state.db.read, &id).await? else {
        return Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" })));
    };

    let entries = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
    if !entries.iter().any(|entry| entry.id == key_id) {
        return Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Key not found in pool" })));
    }

    let remaining: Vec<UpstreamKeyEntry> = entries
        .into_iter()
        .filter(|entry| entry.id != key_id)
        .collect();

    row.api_key = first_active_key(&remaining);
    row.api_keys = Some(serde_json::to_string(&remaining).unwrap_or_else(|_| "[]".to_string()));
    row.updated_at = now_ms();
    upstreams::update_upstream_row(&state.db.write, &row).await?;

    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "message": "Key deleted successfully",
        "totalKeysCount": remaining.len(),
        "activeKeysCount": active_count(&remaining),
        "keyEntries": masked(&remaining),
    })))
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
    use std::time::Duration;

    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;

    let Some(mut row) = upstreams::find_upstream(&state.db.read, &path.into_inner()).await? else {
        return Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" })));
    };

    let is_follow = row.follow_upstream != 0;
    let entries = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
    let key = entries
        .iter()
        .find(|entry| entry.is_active)
        .or_else(|| entries.first())
        .map(|entry| entry.key.clone())
        .unwrap_or_else(|| row.api_key.clone());

    if key.is_empty() && !is_follow {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "No API key configured for this upstream",
        })));
    }

    let current_models = parse_upstream_models(row.models.as_deref());
    let existing_enabled: HashMap<String, bool> = current_models
        .iter()
        .filter_map(|model| {
            model
                .get("id")
                .and_then(Value::as_str)
                .map(|id| (id.to_string(), model_enabled(model)))
        })
        .collect();

    let mut fetched_ids: Vec<String> = Vec::new();
    let mut upstream_enabled: HashMap<String, bool> = HashMap::new();

    if is_follow {
        let base = crate::services::upstreams::base_url(&row);
        let url = if base.ends_with("/v1") {
            format!("{base}/models")
        } else {
            format!("{base}/v1/models")
        };

        let mut request = state.http.get(&url);
        if key.is_empty() {
            request = request.header("Accept", "application/json");
        } else {
            request = request.header("Authorization", format!("Bearer {key}"));
        }

        if let Ok(response) = request.timeout(Duration::from_secs(15)).send().await {
            if response.status().is_success() {
                if let Ok(data) = response.json::<Value>().await {
                    if let Some(items) = data.get("data").and_then(Value::as_array) {
                        for model in items {
                            if let Some(id) = model.get("id").and_then(Value::as_str) {
                                fetched_ids.push(id.to_string());
                                if let Some(enabled) = model.get("enabled") {
                                    upstream_enabled.insert(
                                        id.to_string(),
                                        crate::services::upstreams::js_truthy(enabled),
                                    );
                                }
                            }
                        }
                    }
                }
            }
        }

        if fetched_ids.is_empty() {
            if let Ok(live) =
                crate::services::upstreams::fetch_bandelbanget_models(&state.http).await
            {
                for model in live {
                    if let Some(id) = model.get("id").and_then(Value::as_str) {
                        fetched_ids.push(id.to_string());
                        upstream_enabled.insert(
                            id.to_string(),
                            model
                                .get("enabled")
                                .map(crate::services::upstreams::js_truthy)
                                .unwrap_or(false),
                        );
                    }
                }
            }
        }
    } else if row.provider == "openai" {
        let base = crate::services::upstreams::base_url(&row);
        let lower_name = row.name.to_lowercase();

        if base.contains("githubcopilot.com")
            || key.starts_with("ghu_")
            || key.starts_with("gho_")
            || lower_name.contains("copilot")
        {
            fetched_ids = match crate::services::upstreams::fetch_copilot_live_models(
                &state.http,
                &key,
            )
            .await
            {
                Ok(models) => models.into_iter().map(|(id, _)| id).collect(),
                Err(_) => crate::services::upstreams::COPILOT_DEFAULT_MODELS
                    .iter()
                    .map(|id| id.to_string())
                    .collect(),
            };
        } else if base.contains("cloudcode-pa.googleapis.com")
            || key.starts_with("ya29.")
            || lower_name.contains("antigravity")
        {
            fetched_ids =
                crate::services::upstreams::fetch_antigravity_live_models(&state.http, &key)
                    .await
                    .into_iter()
                    .map(|(id, _)| id)
                    .collect();
        } else if base.contains("chatgpt.com/backend-api/codex") || lower_name.contains("codex") {
            fetched_ids = crate::services::upstreams::CODEX_DEFAULT_MODELS
                .iter()
                .map(|id| id.to_string())
                .collect();
        } else if base.contains("bandelbanget.xyz") || lower_name.contains("bandelbanget") {
            if let Ok(live) =
                crate::services::upstreams::fetch_bandelbanget_models(&state.http).await
            {
                fetched_ids = live
                    .iter()
                    .filter_map(|model| model.get("id").and_then(Value::as_str))
                    .map(str::to_string)
                    .collect();
            }
        } else {
            let url = format!("{base}/models");
            match state
                .http
                .get(&url)
                .header("Authorization", format!("Bearer {key}"))
                .timeout(Duration::from_secs(12))
                .send()
                .await
            {
                Ok(response) if response.status().is_success() => {
                    if let Ok(data) = response.json::<Value>().await {
                        if let Some(items) = data.get("data").and_then(Value::as_array) {
                            fetched_ids = items
                                .iter()
                                .filter_map(|model| model.get("id").and_then(Value::as_str))
                                .map(str::to_string)
                                .collect();
                        }
                    }
                }
                Ok(response) => {
                    let status = response.status();
                    let text = response.text().await.unwrap_or_default();
                    return Ok(HttpResponse::Ok().json(json!({
                        "success": false,
                        "error": format!("Upstream error HTTP {status}: {}", crate::services::upstreams::truncate_chars(&text, 150)),
                    })));
                }
                Err(error) => {
                    return Ok(HttpResponse::Ok().json(json!({
                        "success": false,
                        "error": error.to_string(),
                    })));
                }
            }
        }
    } else {
        // Anthropic
        let base = crate::services::upstreams::base_url(&row);
        let url = format!("{base}/v1/models");
        if let Ok(response) = state
            .http
            .get(&url)
            .header("x-api-key", &key)
            .header("anthropic-version", "2023-06-01")
            .timeout(Duration::from_secs(8))
            .send()
            .await
        {
            if response.status().is_success() {
                if let Ok(data) = response.json::<Value>().await {
                    if let Some(items) = data.get("data").and_then(Value::as_array) {
                        fetched_ids = items
                            .iter()
                            .filter_map(|model| model.get("id").and_then(Value::as_str))
                            .map(str::to_string)
                            .collect();
                    }
                }
            }
        }
        if fetched_ids.is_empty() {
            fetched_ids = crate::services::upstreams::CLAUDE_DEFAULT_MODELS
                .iter()
                .map(|id| id.to_string())
                .collect();
        }
    }

    fetched_ids.sort();
    fetched_ids.dedup();

    if fetched_ids.is_empty() {
        return Ok(HttpResponse::Ok().json(json!({
            "success": false,
            "error": "No models returned by upstream provider",
        })));
    }

    // Any existing configured model keeps its enabled value; new models
    // default to disabled (or to the upstream flag for pass-through).
    let new_models: Vec<Value> = fetched_ids
        .iter()
        .map(|id| {
            json!({
                "id": id,
                "enabled": if is_follow {
                    upstream_enabled.get(id).copied().unwrap_or(true)
                } else {
                    existing_enabled.get(id).copied().unwrap_or(false)
                },
            })
        })
        .collect();

    row.models = Some(serde_json::to_string(&new_models).unwrap_or_else(|_| "[]".to_string()));
    row.updated_at = now_ms();
    upstreams::update_upstream_row(&state.db.write, &row).await?;

    let enabled_count = new_models
        .iter()
        .filter(|model| model_enabled(model))
        .count();
    Ok(HttpResponse::Ok().json(json!({
        "success": true,
        "models": new_models,
        "count": new_models.len(),
        "enabledCount": enabled_count,
    })))
}

async fn test_upstream(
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
    let key = entries
        .iter()
        .find(|entry| entry.is_active)
        .or_else(|| entries.first())
        .map(|entry| entry.key.clone())
        .unwrap_or_else(|| row.api_key.clone());

    if key.is_empty() {
        return Ok(HttpResponse::BadRequest().json(json!({
            "success": false,
            "error": "No API key configured or active for this upstream",
        })));
    }

    let result = crate::services::upstreams::test_single_key(
        &state.http,
        &row.provider,
        row.base_url.as_deref(),
        &key,
    )
    .await;
    Ok(HttpResponse::Ok().json(result))
}

async fn test_upstream_key(
    req: HttpRequest,
    path: web::Path<(String, String)>,
    auth: AuthContext,
) -> Result<HttpResponse, AppError> {
    auth.require_admin_or_key("Unauthorized access to upstream keys")?;
    let state = guards::state(&req)?;
    let (id, key_id) = path.into_inner();

    let Some(row) = upstreams::find_upstream(&state.db.read, &id).await? else {
        return Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Upstream not found" })));
    };

    let entries = parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
    let Some(target) = entries.iter().find(|entry| entry.id == key_id) else {
        return Ok(HttpResponse::NotFound()
            .json(json!({ "success": false, "error": "Key not found in pool" })));
    };

    let result = crate::services::upstreams::test_single_key(
        &state.http,
        &row.provider,
        row.base_url.as_deref(),
        &target.key,
    )
    .await;

    let mut object = result.as_object().cloned().unwrap_or_default();
    object.insert("keyId".into(), json!(key_id));
    object.insert("keyName".into(), json!(target.name));
    Ok(HttpResponse::Ok().json(Value::Object(object)))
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
        let result = crate::services::upstreams::test_single_key(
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
    let result = crate::services::upstreams::test_single_key(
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
