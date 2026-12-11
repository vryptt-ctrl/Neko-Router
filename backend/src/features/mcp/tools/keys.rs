//! Client (secret) key and router integration key tools.

use serde_json::{json, Map, Value};

use super::schema::{as_bool, as_i64, as_string, as_string_array, object_schema, pretty};
use super::{McpToolResult, ToolAuth};
use crate::error::AppError;
use crate::features::keys::repo as keys;
use crate::features::keys::service::{
    self as key_service, AdjustQuotaInput, CreateClientKeyInput, CreateRouterKeyInput,
    UpdateClientKeyInput, UpdateRouterKeyInput,
};
use crate::features::providers::service::mask_key;
use crate::platform::db::models::{ApiKey, ClientKey};
use crate::state::AppState;

const PLAINTEXT_WARNING: &str =
    "WARNING: the full key is shown only once. Store it securely; it cannot be retrieved later.";
const MAX_ALLOWED_PROVIDERS: usize = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeysTool {
    ListClientKeys,
    GetClientKey,
    CreateClientKey,
    UpdateClientKey,
    DeleteClientKey,
    RotateClientKey,
    AdjustClientKeyQuota,
    ResetClientKeyQuota,
    ListRouterKeys,
    CreateRouterKey,
    UpdateRouterKey,
    RotateRouterKey,
    DeleteRouterKey,
}

impl KeysTool {
    pub fn all() -> Vec<Self> {
        vec![
            Self::ListClientKeys,
            Self::GetClientKey,
            Self::CreateClientKey,
            Self::UpdateClientKey,
            Self::DeleteClientKey,
            Self::RotateClientKey,
            Self::AdjustClientKeyQuota,
            Self::ResetClientKeyQuota,
            Self::ListRouterKeys,
            Self::CreateRouterKey,
            Self::UpdateRouterKey,
            Self::RotateRouterKey,
            Self::DeleteRouterKey,
        ]
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::ListClientKeys => "list_client_keys",
            Self::GetClientKey => "get_client_key",
            Self::CreateClientKey => "create_client_key",
            Self::UpdateClientKey => "update_client_key",
            Self::DeleteClientKey => "delete_client_key",
            Self::RotateClientKey => "rotate_client_key",
            Self::AdjustClientKeyQuota => "adjust_client_key_quota",
            Self::ResetClientKeyQuota => "reset_client_key_quota",
            Self::ListRouterKeys => "list_router_keys",
            Self::CreateRouterKey => "create_router_key",
            Self::UpdateRouterKey => "update_router_key",
            Self::RotateRouterKey => "rotate_router_key",
            Self::DeleteRouterKey => "delete_router_key",
        }
    }

    pub fn description(&self) -> &'static str {
        match self {
            Self::ListClientKeys => {
                "List AI proxy secret keys with masked values, quotas and status."
            }
            Self::GetClientKey => "Get one AI proxy secret key with its value masked.",
            Self::CreateClientKey => {
                "Create an AI proxy secret key; the plaintext key is returned once."
            }
            Self::UpdateClientKey => {
                "Update an AI proxy secret key's name, limits, providers or status."
            }
            Self::DeleteClientKey => "Delete an AI proxy secret key.",
            Self::RotateClientKey => {
                "Rotate an AI proxy secret key; the new plaintext key is returned once."
            }
            Self::AdjustClientKeyQuota => {
                "Adjust an AI proxy secret key's token/rate limits or used tokens."
            }
            Self::ResetClientKeyQuota => "Reset an AI proxy secret key's used token count to zero.",
            Self::ListRouterKeys => "List router integration API keys (masked).",
            Self::CreateRouterKey => {
                "Create a router integration API key; the plaintext key is returned once."
            }
            Self::UpdateRouterKey => {
                "Update a router integration API key's name, description or status."
            }
            Self::RotateRouterKey => {
                "Rotate a router integration API key; the new plaintext key is returned once."
            }
            Self::DeleteRouterKey => {
                "Delete a router integration API key and unlink its secret keys."
            }
        }
    }

    pub fn input_schema(&self) -> Value {
        match self {
            Self::ListClientKeys | Self::ListRouterKeys => object_schema(json!({}), &[]),
            Self::GetClientKey
            | Self::DeleteClientKey
            | Self::ResetClientKeyQuota
            | Self::DeleteRouterKey => object_schema(
                json!({
                    "id": { "type": "string", "minLength": 1, "description": "Key id" },
                }),
                &["id"],
            ),
            Self::CreateClientKey => object_schema(
                json!({
                    "name": { "type": "string", "minLength": 1 },
                    "apiKeyId": { "type": "string", "description": "Parent router integration key id; defaults to the first key" },
                    "customKey": { "type": "string", "description": "Optional custom key string" },
                    "tokenLimit": { "type": "integer", "minimum": 0 },
                    "rateLimit": { "type": "integer", "minimum": 0 },
                    "allowedProviders": {
                        "type": "array",
                        "items": { "type": "string" },
                        "maxItems": 50,
                    },
                    "roundRobinProviders": { "type": "boolean" },
                    "isFollowUpstream": { "type": "boolean" },
                }),
                &["name"],
            ),
            Self::UpdateClientKey => object_schema(
                json!({
                    "id": { "type": "string", "minLength": 1, "description": "Key id" },
                    "name": { "type": "string" },
                    "apiKeyId": { "type": "string", "description": "Parent router key id; an empty string unassigns" },
                    "isActive": { "type": "boolean" },
                    "tokenLimit": { "type": "integer", "description": "0 clears the limit" },
                    "rateLimit": { "type": "integer", "description": "0 clears the limit" },
                    "adjustTokenLimit": { "type": "integer" },
                    "usedTokens": { "type": "integer", "minimum": 0 },
                    "adjustTokens": { "type": "integer" },
                    "resetUsedTokens": { "type": "boolean" },
                    "allowedProviders": {
                        "type": "array",
                        "items": { "type": "string" },
                        "maxItems": 50,
                    },
                    "roundRobinProviders": { "type": "boolean" },
                }),
                &["id"],
            ),
            Self::RotateClientKey | Self::RotateRouterKey => object_schema(
                json!({
                    "id": { "type": "string", "minLength": 1, "description": "Key id" },
                    "customKey": { "type": "string", "description": "Optional custom key string" },
                }),
                &["id"],
            ),
            Self::AdjustClientKeyQuota => object_schema(
                json!({
                    "id": { "type": "string", "minLength": 1, "description": "Key id" },
                    "deltaTokenLimit": { "type": "integer" },
                    "setTokenLimit": { "type": "integer", "description": "0 clears the limit" },
                    "deltaUsedTokens": { "type": "integer" },
                    "setUsedTokens": { "type": "integer", "minimum": 0 },
                    "resetUsed": { "type": "boolean" },
                    "setRateLimit": { "type": "integer", "description": "0 clears the limit" },
                }),
                &["id"],
            ),
            Self::CreateRouterKey => object_schema(
                json!({
                    "name": { "type": "string", "minLength": 1 },
                    "description": { "type": "string" },
                    "customKey": { "type": "string", "description": "Optional custom key string" },
                }),
                &["name"],
            ),
            Self::UpdateRouterKey => object_schema(
                json!({
                    "id": { "type": "string", "minLength": 1, "description": "Key id" },
                    "name": { "type": "string" },
                    "description": { "type": "string" },
                    "isActive": { "type": "boolean" },
                }),
                &["id"],
            ),
        }
    }

    pub fn annotations(&self) -> Value {
        let read_only = matches!(
            self,
            Self::ListClientKeys | Self::ListRouterKeys | Self::GetClientKey
        );
        let destructive = matches!(self, Self::DeleteClientKey | Self::DeleteRouterKey);
        let idempotent = matches!(
            self,
            Self::ListClientKeys
                | Self::ListRouterKeys
                | Self::GetClientKey
                | Self::UpdateClientKey
                | Self::UpdateRouterKey
                | Self::ResetClientKeyQuota
                | Self::DeleteClientKey
                | Self::DeleteRouterKey
        );
        json!({
            "readOnlyHint": read_only,
            "destructiveHint": destructive,
            "idempotentHint": idempotent,
            "openWorldHint": false,
        })
    }

    pub async fn call(
        &self,
        state: &AppState,
        auth: &ToolAuth,
        args: &Map<String, Value>,
    ) -> McpToolResult {
        // List tools predate the auth check; keep their behaviour unchanged.
        if !matches!(self, Self::ListClientKeys | Self::ListRouterKeys) && !auth.can_admin() {
            let message = match self {
                Self::CreateRouterKey
                | Self::UpdateRouterKey
                | Self::RotateRouterKey
                | Self::DeleteRouterKey => "Unauthorized access to router integration API keys",
                _ => "Unauthorized access to Secret Keys",
            };
            return McpToolResult::error(message);
        }

        match self {
            Self::ListClientKeys => match keys::list_client_keys(&state.db.read).await {
                Ok(rows) => {
                    let entries: Vec<Value> = rows
                        .into_iter()
                        .map(|row| {
                            json!({
                                "id": row.id,
                                "name": row.name,
                                "key": mask_key(&row.key),
                                "isActive": row.is_active != 0,
                                "tokenLimit": row.token_limit,
                                "usedTokens": row.used_tokens,
                                "rateLimit": row.rate_limit,
                                "allowedProviders": row.allowed_providers,
                            })
                        })
                        .collect();
                    McpToolResult::ok(pretty(&Value::Array(entries)))
                }
                Err(error) => McpToolResult::error(error.to_string()),
            },
            Self::ListRouterKeys => match keys::list_router_keys(&state.db.read).await {
                Ok(rows) => {
                    let entries: Vec<Value> = rows
                        .into_iter()
                        .map(|row| {
                            json!({
                                "id": row.id,
                                "name": row.name,
                                "key": mask_key(&row.key),
                                "isActive": row.is_active != 0,
                                "lastUsedAt": row.last_used_at,
                            })
                        })
                        .collect();
                    McpToolResult::ok(pretty(&Value::Array(entries)))
                }
                Err(error) => McpToolResult::error(error.to_string()),
            },
            Self::GetClientKey => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                match key_service::get_client_key(&state.db, id).await {
                    Ok(row) => {
                        let api_key_name = match row.api_key_id.as_deref() {
                            Some(parent_id) => keys::find_api_key(&state.db.read, parent_id)
                                .await
                                .ok()
                                .flatten()
                                .map(|parent| parent.name),
                            None => None,
                        };
                        McpToolResult::ok(pretty(&client_key_view(&row, api_key_name.as_deref())))
                    }
                    Err(error) => service_error(error),
                }
            }
            Self::CreateClientKey => {
                let Some(name) = as_string(args, "name") else {
                    return McpToolResult::error("name is required");
                };
                let input = CreateClientKeyInput {
                    name: name.to_string(),
                    api_key_id: as_string(args, "apiKeyId").map(str::to_string),
                    custom_key: as_string(args, "customKey").map(str::to_string),
                    token_limit: as_f64(args, "tokenLimit"),
                    rate_limit: as_f64(args, "rateLimit"),
                    allowed_providers: capped_strings(args, "allowedProviders"),
                    round_robin_providers: as_bool(args, "roundRobinProviders"),
                    is_follow_upstream: as_bool(args, "isFollowUpstream"),
                };
                match key_service::create_client_key(&state.db, input).await {
                    Ok(created) => {
                        let row = &created.row;
                        McpToolResult::ok(pretty(&json!({
                            "success": true,
                            "key": {
                                "id": row.id,
                                "apiKeyId": row.api_key_id,
                                "apiKeyName": created.api_key_name,
                                "name": row.name,
                                "key": row.key,
                                "isActive": row.is_active,
                                "rateLimit": row.rate_limit,
                                "tokenLimit": row.token_limit,
                                "usedTokens": row.used_tokens,
                                "allowedProviders": created.allowed_providers,
                                "roundRobinProviders": created.round_robin,
                                "isFollowUpstream": created.is_follow,
                                "createdAt": row.created_at,
                            },
                            "warning": PLAINTEXT_WARNING,
                        })))
                    }
                    Err(error) => service_error(error),
                }
            }
            Self::UpdateClientKey => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                let input = UpdateClientKeyInput {
                    name: as_string(args, "name").map(str::to_string),
                    api_key_id: arg_value(args, "apiKeyId"),
                    is_active: as_bool(args, "isActive"),
                    token_limit: arg_value(args, "tokenLimit"),
                    rate_limit: arg_value(args, "rateLimit"),
                    adjust_token_limit: as_f64(args, "adjustTokenLimit"),
                    used_tokens: as_f64(args, "usedTokens"),
                    adjust_tokens: as_f64(args, "adjustTokens"),
                    reset_used_tokens: as_bool(args, "resetUsedTokens"),
                    allowed_providers: capped_strings(args, "allowedProviders"),
                    round_robin_providers: as_bool(args, "roundRobinProviders"),
                };
                match key_service::update_client_key(&state.db, id, input).await {
                    Ok(row) => McpToolResult::ok(pretty(&json!({
                        "success": true,
                        "key": client_key_view(&row, None),
                    }))),
                    Err(error) => service_error(error),
                }
            }
            Self::DeleteClientKey => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                match key_service::delete_client_key(&state.db, id).await {
                    Ok(()) => McpToolResult::ok(pretty(&json!({ "success": true }))),
                    Err(error) => service_error(error),
                }
            }
            Self::RotateClientKey => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                let custom_key = as_string(args, "customKey");
                match key_service::rotate_client_key(&state.db, id, custom_key).await {
                    Ok(rotated) => McpToolResult::ok(pretty(&json!({
                        "success": true,
                        "message": "Secret key rotated successfully",
                        "key": rotated.key,
                        "displayKey": rotated.display_key,
                        "warning": PLAINTEXT_WARNING,
                    }))),
                    Err(error) => service_error(error),
                }
            }
            Self::AdjustClientKeyQuota => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                let input = AdjustQuotaInput {
                    delta_token_limit: as_f64(args, "deltaTokenLimit"),
                    set_token_limit: arg_value(args, "setTokenLimit"),
                    delta_used_tokens: as_f64(args, "deltaUsedTokens"),
                    set_used_tokens: as_f64(args, "setUsedTokens"),
                    reset_used: as_bool(args, "resetUsed"),
                    set_rate_limit: arg_value(args, "setRateLimit"),
                };
                match key_service::adjust_client_key_quota(&state.db, id, input).await {
                    Ok(row) => McpToolResult::ok(pretty(&json!({
                        "success": true,
                        "message": "Key quota and limits updated successfully",
                        "key": client_key_view(&row, None),
                    }))),
                    Err(error) => service_error(error),
                }
            }
            Self::ResetClientKeyQuota => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                match key_service::reset_client_key_quota(&state.db, id).await {
                    Ok(()) => McpToolResult::ok(pretty(&json!({
                        "success": true,
                        "message": "Token quota usage reset to 0",
                    }))),
                    Err(error) => service_error(error),
                }
            }
            Self::CreateRouterKey => {
                let Some(name) = as_string(args, "name") else {
                    return McpToolResult::error("name is required");
                };
                let input = CreateRouterKeyInput {
                    name: name.to_string(),
                    description: as_string(args, "description").map(str::to_string),
                    custom_key: as_string(args, "customKey").map(str::to_string),
                };
                match key_service::create_router_key(&state.db, input).await {
                    Ok(row) => McpToolResult::ok(pretty(&json!({
                        "success": true,
                        "key": {
                            "id": row.id,
                            "name": row.name,
                            "key": row.key,
                            "description": row.description,
                            "isActive": true,
                            "secretKeysCount": 0,
                            "createdAt": row.created_at,
                            "lastUsedAt": null,
                        },
                        "warning": PLAINTEXT_WARNING,
                    }))),
                    Err(error) => service_error(error),
                }
            }
            Self::UpdateRouterKey => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                let input = UpdateRouterKeyInput {
                    name: as_string(args, "name").map(str::to_string),
                    description: arg_value(args, "description"),
                    is_active: as_bool(args, "isActive"),
                };
                match key_service::update_router_key(&state.db, id, input).await {
                    Ok(row) => McpToolResult::ok(pretty(&json!({
                        "success": true,
                        "key": router_key_view(&row),
                    }))),
                    Err(error) => service_error(error),
                }
            }
            Self::RotateRouterKey => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                let custom_key = as_string(args, "customKey");
                match key_service::rotate_router_key(&state.db, id, custom_key).await {
                    Ok(rotated) => McpToolResult::ok(pretty(&json!({
                        "success": true,
                        "message": "Router API key rotated successfully",
                        "key": rotated.key,
                        "displayKey": rotated.display_key,
                        "warning": PLAINTEXT_WARNING,
                    }))),
                    Err(error) => service_error(error),
                }
            }
            Self::DeleteRouterKey => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                match key_service::delete_router_key(&state.db, id).await {
                    Ok(()) => McpToolResult::ok(pretty(&json!({ "success": true }))),
                    Err(error) => service_error(error),
                }
            }
        }
    }
}

fn service_error(error: AppError) -> McpToolResult {
    McpToolResult::error(error.message)
}

fn as_f64(args: &Map<String, Value>, name: &str) -> Option<f64> {
    as_i64(args, name).map(|value| value as f64)
}

fn arg_value(args: &Map<String, Value>, name: &str) -> Option<Value> {
    args.get(name).cloned()
}

fn capped_strings(args: &Map<String, Value>, name: &str) -> Option<Vec<String>> {
    as_string_array(args, name).map(|mut values| {
        values.truncate(MAX_ALLOWED_PROVIDERS);
        values
    })
}

fn parse_allowed(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw).unwrap_or_default()
}

fn client_key_view(row: &ClientKey, api_key_name: Option<&str>) -> Value {
    json!({
        "id": row.id,
        "apiKeyId": row.api_key_id,
        "apiKeyName": api_key_name,
        "name": row.name,
        "key": mask_key(&row.key),
        "isActive": row.is_active != 0,
        "rateLimit": row.rate_limit,
        "tokenLimit": row.token_limit,
        "usedTokens": row.used_tokens,
        "allowedProviders": parse_allowed(&row.allowed_providers),
        "roundRobinProviders": row.round_robin_providers != 0,
        "isFollowUpstream": row.is_follow_upstream != 0,
        "createdAt": row.created_at,
        "lastUsedAt": row.last_used_at,
    })
}

fn router_key_view(row: &ApiKey) -> Value {
    json!({
        "id": row.id,
        "name": row.name,
        "key": mask_key(&row.key),
        "description": row.description,
        "isActive": row.is_active == 1,
        "createdAt": row.created_at,
        "lastUsedAt": row.last_used_at,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Config;
    use crate::platform::db::Databases;
    use tempfile::tempdir;

    async fn test_state() -> (AppState, tempfile::TempDir) {
        let dir = tempdir().unwrap();
        let mut config = Config::from_env();
        config.db_path = dir.path().join("router.db").to_string_lossy().into_owned();
        let databases = Databases::connect(&config).await.unwrap();
        crate::platform::db::migrations::run(&databases.write)
            .await
            .unwrap();
        (
            AppState::new(config, databases, "test-secret".to_string()),
            dir,
        )
    }

    fn admin() -> ToolAuth {
        ToolAuth {
            is_admin: true,
            is_owner: true,
            via_router_key: false,
            user_id: None,
            client_key: None,
        }
    }

    fn args(value: Value) -> Map<String, Value> {
        value.as_object().cloned().unwrap_or_default()
    }

    async fn call(state: &AppState, tool: KeysTool, value: Value) -> McpToolResult {
        tool.call(state, &admin(), &args(value)).await
    }

    fn parse(result: &McpToolResult) -> Value {
        assert!(!result.is_error, "unexpected tool error: {}", result.text);
        serde_json::from_str(&result.text).unwrap()
    }

    #[tokio::test]
    async fn client_key_lifecycle_masks_secrets() {
        let (state, _dir) = test_state().await;

        let created = parse(
            &call(
                &state,
                KeysTool::CreateClientKey,
                json!({
                    "name": "first",
                    "tokenLimit": 1000,
                    "rateLimit": 10,
                    "allowedProviders": ["openai-compatible", "anthropic"],
                }),
            )
            .await,
        );
        assert_eq!(created["success"], true);
        assert!(created["warning"].is_string());
        let id = created["key"]["id"].as_str().unwrap().to_string();
        let raw = created["key"]["key"].as_str().unwrap().to_string();
        assert!(raw.starts_with("sk-neko-"));
        assert_eq!(created["key"]["tokenLimit"], 1000);

        let listed = parse(&call(&state, KeysTool::ListClientKeys, json!({})).await);
        let entry = listed
            .as_array()
            .unwrap()
            .iter()
            .find(|entry| entry["id"] == id.as_str())
            .unwrap();
        assert_eq!(entry["key"], mask_key(&raw));
        assert_ne!(entry["key"], raw);

        let got = parse(&call(&state, KeysTool::GetClientKey, json!({ "id": id })).await);
        assert_eq!(got["key"], mask_key(&raw));
        assert!(!got.to_string().contains(raw.as_str()));

        let updated = parse(
            &call(
                &state,
                KeysTool::UpdateClientKey,
                json!({ "id": id, "name": "renamed", "isActive": false, "tokenLimit": 500 }),
            )
            .await,
        );
        assert_eq!(updated["key"]["name"], "renamed");
        assert_eq!(updated["key"]["isActive"], false);
        assert_eq!(updated["key"]["tokenLimit"], 500);
        assert_eq!(updated["key"]["key"], mask_key(&raw));

        let adjusted = parse(
            &call(
                &state,
                KeysTool::AdjustClientKeyQuota,
                json!({
                    "id": id,
                    "deltaTokenLimit": 100,
                    "deltaUsedTokens": 25,
                    "setRateLimit": 5,
                }),
            )
            .await,
        );
        assert_eq!(adjusted["key"]["tokenLimit"], 600);
        assert_eq!(adjusted["key"]["usedTokens"], 25);
        assert_eq!(adjusted["key"]["rateLimit"], 5);

        let reset = parse(&call(&state, KeysTool::ResetClientKeyQuota, json!({ "id": id })).await);
        assert_eq!(reset["success"], true);
        let got = parse(&call(&state, KeysTool::GetClientKey, json!({ "id": id })).await);
        assert_eq!(got["usedTokens"], 0);

        let rotated = parse(&call(&state, KeysTool::RotateClientKey, json!({ "id": id })).await);
        let rotated_raw = rotated["key"].as_str().unwrap().to_string();
        assert!(rotated_raw.starts_with("sk-neko-"));
        assert_ne!(rotated_raw, raw);
        assert!(rotated["warning"].is_string());
        assert!(rotated["displayKey"].is_string());

        let deleted = parse(&call(&state, KeysTool::DeleteClientKey, json!({ "id": id })).await);
        assert_eq!(deleted["success"], true);
        let listed = parse(&call(&state, KeysTool::ListClientKeys, json!({})).await);
        assert!(listed
            .as_array()
            .unwrap()
            .iter()
            .all(|entry| entry["id"] != id.as_str()));
        let missing = call(&state, KeysTool::GetClientKey, json!({ "id": id })).await;
        assert!(missing.is_error);
        assert_eq!(missing.text, "Key not found");
    }

    #[tokio::test]
    async fn router_key_lifecycle_returns_plaintext_once() {
        let (state, _dir) = test_state().await;

        let created = parse(
            &call(
                &state,
                KeysTool::CreateRouterKey,
                json!({ "name": "integration", "description": "for tests" }),
            )
            .await,
        );
        assert_eq!(created["success"], true);
        assert!(created["warning"].is_string());
        let id = created["key"]["id"].as_str().unwrap().to_string();
        let raw = created["key"]["key"].as_str().unwrap().to_string();
        assert!(raw.starts_with("nr-api-"));

        let listed = parse(&call(&state, KeysTool::ListRouterKeys, json!({})).await);
        let entry = listed
            .as_array()
            .unwrap()
            .iter()
            .find(|entry| entry["id"] == id.as_str())
            .unwrap();
        assert_eq!(entry["key"], mask_key(&raw));

        let updated = parse(
            &call(
                &state,
                KeysTool::UpdateRouterKey,
                json!({ "id": id, "name": "renamed", "description": "updated", "isActive": false }),
            )
            .await,
        );
        assert_eq!(updated["key"]["name"], "renamed");
        assert_eq!(updated["key"]["description"], "updated");
        assert_eq!(updated["key"]["isActive"], false);
        assert_eq!(updated["key"]["key"], mask_key(&raw));

        let rotated = parse(&call(&state, KeysTool::RotateRouterKey, json!({ "id": id })).await);
        let rotated_raw = rotated["key"].as_str().unwrap().to_string();
        assert!(rotated_raw.starts_with("nr-api-"));
        assert_ne!(rotated_raw, raw);
        assert!(rotated["warning"].is_string());

        let deleted = parse(&call(&state, KeysTool::DeleteRouterKey, json!({ "id": id })).await);
        assert_eq!(deleted["success"], true);
        let listed = parse(&call(&state, KeysTool::ListRouterKeys, json!({})).await);
        assert!(listed
            .as_array()
            .unwrap()
            .iter()
            .all(|entry| entry["id"] != id.as_str()));
    }

    #[tokio::test]
    async fn mutations_require_admin_or_router_key() {
        let (state, _dir) = test_state().await;
        let result = KeysTool::CreateClientKey
            .call(&state, &ToolAuth::default(), &args(json!({ "name": "x" })))
            .await;
        assert!(result.is_error);
        assert_eq!(result.text, "Unauthorized access to Secret Keys");

        let result = KeysTool::DeleteRouterKey
            .call(&state, &ToolAuth::default(), &args(json!({ "id": "ak_x" })))
            .await;
        assert!(result.is_error);
        assert_eq!(
            result.text,
            "Unauthorized access to router integration API keys"
        );
    }
}
