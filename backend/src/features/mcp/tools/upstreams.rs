//! Upstream provider tools.

use std::time::Duration;

use serde_json::{json, Map, Value};

use super::schema::{as_string, as_string_array, object_schema, pretty};
use super::{McpToolResult, ToolAuth};
use crate::features::providers::repo as upstream_repo;
use crate::features::providers::service::{
    self as upstream_service, mask_key, masked, parse_upstream, AddKeysInput, AddKeysOutcome,
    CreateUpstreamInput, CreateUpstreamOutcome, DeleteKeyOutcome, FetchModelsOutcome,
    KeyEntryInput, ParsedUpstream, PatchUpstreamInput, PatchUpstreamOutcome, TestUpstreamOutcome,
    UNAUTHORIZED_UPSTREAM,
};
use crate::platform::db::models::UpstreamKey;
use crate::state::AppState;

const MAX_KEYS: usize = 50;
const NETWORK_TIMEOUT_SECS: u64 = 30;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpstreamsTool {
    ListUpstreams,
    GetUpstream,
    CreateUpstream,
    UpdateUpstream,
    DeleteUpstream,
    TestUpstream,
    FetchUpstreamModels,
    AddUpstreamKeys,
    DeleteUpstreamKey,
}

impl UpstreamsTool {
    pub fn all() -> Vec<Self> {
        vec![
            Self::ListUpstreams,
            Self::GetUpstream,
            Self::CreateUpstream,
            Self::UpdateUpstream,
            Self::DeleteUpstream,
            Self::TestUpstream,
            Self::FetchUpstreamModels,
            Self::AddUpstreamKeys,
            Self::DeleteUpstreamKey,
        ]
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::ListUpstreams => "list_upstreams",
            Self::GetUpstream => "get_upstream",
            Self::CreateUpstream => "create_upstream",
            Self::UpdateUpstream => "update_upstream",
            Self::DeleteUpstream => "delete_upstream",
            Self::TestUpstream => "test_upstream",
            Self::FetchUpstreamModels => "fetch_upstream_models",
            Self::AddUpstreamKeys => "add_upstream_keys",
            Self::DeleteUpstreamKey => "delete_upstream_key",
        }
    }

    pub fn description(&self) -> &'static str {
        match self {
            Self::ListUpstreams => "List upstream providers with masked credentials.",
            Self::GetUpstream => {
                "Get one upstream provider with its API key and every key-pool entry masked."
            }
            Self::CreateUpstream => {
                "Create an upstream provider. Mirrors POST /api/upstreams; secrets are masked in the response."
            }
            Self::UpdateUpstream => {
                "Update an upstream provider. Mirrors PATCH /api/upstreams/{id}; secrets are masked in the response."
            }
            Self::DeleteUpstream => "Delete an upstream provider and its key pool.",
            Self::TestUpstream => {
                "Test the active key (or a specific keyId) of an upstream provider (30s timeout)."
            }
            Self::FetchUpstreamModels => {
                "Fetch the live model list from an upstream provider and store it (30s timeout)."
            }
            Self::AddUpstreamKeys => {
                "Add one or more API keys to an upstream provider's key pool (max 50)."
            }
            Self::DeleteUpstreamKey => "Delete one API key from an upstream provider's key pool.",
        }
    }

    pub fn input_schema(&self) -> Value {
        match self {
            Self::ListUpstreams => object_schema(json!({}), &[]),
            Self::GetUpstream | Self::FetchUpstreamModels | Self::DeleteUpstream => {
                object_schema(json!({ "id": id_schema() }), &["id"])
            }
            Self::CreateUpstream => object_schema(
                json!({
                    "provider": { "type": "string", "minLength": 1, "description": "Provider id, e.g. openai or anthropic" },
                    "name": { "type": "string", "description": "Display name (a random alias is generated when empty)" },
                    "prefix": { "type": "string", "description": "Optional model prefix" },
                    "apiKey": { "type": "string", "description": "Single key or newline/comma separated keys" },
                    "apiKeys": { "type": "array", "maxItems": MAX_KEYS, "items": { "type": "string" } },
                    "rawKeys": { "type": "string", "description": "Raw key blob, one key per line" },
                    "keyEntries": key_entries_schema(),
                    "baseUrl": { "type": "string" },
                    "weight": { "type": "integer" },
                    "roundRobin": { "type": "boolean" },
                    "followUpstream": { "type": "boolean" },
                    "models": { "type": "array", "items": { "type": "object" } },
                    "id": { "type": "string", "description": "Optional explicit upstream id" },
                }),
                &["provider", "name"],
            ),
            Self::UpdateUpstream => object_schema(
                json!({
                    "id": id_schema(),
                    "provider": { "type": "string", "minLength": 1 },
                    "name": { "type": "string" },
                    "prefix": { "type": "string" },
                    "apiKey": { "type": "string" },
                    "apiKeys": { "type": "array", "maxItems": MAX_KEYS, "items": { "type": "string" } },
                    "rawKeys": { "type": "string" },
                    "keyEntries": key_entries_schema(),
                    "baseUrl": { "type": "string" },
                    "isActive": { "type": "boolean" },
                    "roundRobin": { "type": "boolean" },
                    "weight": { "type": "integer" },
                    "followUpstream": { "type": "boolean" },
                    "models": { "type": "array", "items": { "type": "object" } },
                }),
                &["id"],
            ),
            Self::TestUpstream => object_schema(
                json!({
                    "id": id_schema(),
                    "keyId": { "type": "string", "description": "Optional key-pool entry id; defaults to the active key" },
                }),
                &["id"],
            ),
            Self::AddUpstreamKeys => object_schema(
                json!({
                    "id": id_schema(),
                    "keys": {
                        "type": "array",
                        "maxItems": MAX_KEYS,
                        "items": { "type": "string", "minLength": 1 },
                        "description": "Plaintext API keys to append to the pool",
                    },
                    "key": { "type": "string", "description": "Optional single key" },
                    "name": { "type": "string", "description": "Optional label applied to the added keys" },
                    "isActive": { "type": "boolean" },
                    "rawKeys": { "type": "string" },
                    "keyEntries": key_entries_schema(),
                }),
                &["id"],
            ),
            Self::DeleteUpstreamKey => object_schema(
                json!({ "id": id_schema(), "keyId": { "type": "string", "minLength": 1 } }),
                &["id", "keyId"],
            ),
        }
    }

    pub fn annotations(&self) -> Value {
        json!({
            "readOnlyHint": matches!(self, Self::ListUpstreams | Self::GetUpstream),
            "destructiveHint": matches!(self, Self::DeleteUpstream | Self::DeleteUpstreamKey),
            "idempotentHint": matches!(
                self,
                Self::ListUpstreams
                    | Self::GetUpstream
                    | Self::UpdateUpstream
                    | Self::DeleteUpstream
                    | Self::DeleteUpstreamKey
            ),
            "openWorldHint": matches!(self, Self::TestUpstream | Self::FetchUpstreamModels),
        })
    }

    pub async fn call(
        &self,
        state: &AppState,
        auth: &ToolAuth,
        args: &Map<String, Value>,
    ) -> McpToolResult {
        if !matches!(self, Self::ListUpstreams) && !auth.can_admin() {
            return McpToolResult::error(UNAUTHORIZED_UPSTREAM);
        }
        if let Some(api_keys) = args.get("apiKeys").and_then(Value::as_array) {
            if api_keys.len() > MAX_KEYS {
                return McpToolResult::error(format!(
                    "apiKeys must contain at most {MAX_KEYS} entries"
                ));
            }
        }

        match self {
            Self::ListUpstreams => match upstream_repo::list_upstreams(&state.db.read).await {
                Ok(rows) => {
                    let entries: Vec<Value> = rows
                        .into_iter()
                        .map(|row| {
                            json!({
                                "id": row.id,
                                "provider": row.provider,
                                "name": row.name,
                                "prefix": row.prefix,
                                "baseUrl": row.base_url,
                                "isActive": row.is_active != 0,
                                "followUpstream": row.follow_upstream != 0,
                                "roundRobin": row.round_robin != 0,
                                "weight": row.weight,
                                "apiKey": mask_key(&row.api_key),
                            })
                        })
                        .collect();
                    McpToolResult::ok(pretty(&Value::Array(entries)))
                }
                Err(error) => McpToolResult::error(error.to_string()),
            },

            Self::GetUpstream => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                match upstream_service::get_upstream(&state.db, id).await {
                    Ok(Some(row)) => {
                        let parsed = parse_upstream(&row);
                        McpToolResult::ok(pretty(&masked_upstream(&row, &parsed)))
                    }
                    Ok(None) => McpToolResult::error("Upstream key not found"),
                    Err(error) => McpToolResult::error(error.message),
                }
            }

            Self::CreateUpstream => {
                let (Some(provider), Some(name)) =
                    (as_string(args, "provider"), as_string(args, "name"))
                else {
                    return McpToolResult::error("provider and name are required");
                };
                let key_entries = match parse_key_entries(args) {
                    Ok(entries) => entries,
                    Err(error) => return McpToolResult::error(error),
                };
                let input = CreateUpstreamInput {
                    provider: provider.to_string(),
                    name: name.to_string(),
                    prefix: args.get("prefix").cloned(),
                    api_key: as_string(args, "apiKey").map(str::to_string),
                    api_keys: as_string_array(args, "apiKeys"),
                    raw_keys: as_string(args, "rawKeys").map(str::to_string),
                    key_entries,
                    base_url: as_string(args, "baseUrl").map(str::to_string),
                    weight: args.get("weight").and_then(Value::as_f64),
                    round_robin: args.get("roundRobin").and_then(Value::as_bool),
                    follow_upstream: args.get("followUpstream").and_then(Value::as_bool),
                    models: args.get("models").and_then(Value::as_array).cloned(),
                    id: as_string(args, "id").map(str::to_string),
                };
                match upstream_service::create_upstream(&state.db, input).await {
                    Ok(CreateUpstreamOutcome::MissingKey) => {
                        McpToolResult::error("At least one API Key must be provided")
                    }
                    Ok(CreateUpstreamOutcome::Success(created)) => {
                        let created = *created;
                        let parsed = parse_upstream(&created.row);
                        McpToolResult::ok(pretty(&json!({
                            "success": true,
                            "upstream": masked_upstream(&created.row, &parsed),
                        })))
                    }
                    Err(error) => McpToolResult::error(error.message),
                }
            }

            Self::UpdateUpstream => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                let key_entries = match parse_key_entries(args) {
                    Ok(entries) => entries,
                    Err(error) => return McpToolResult::error(error),
                };
                let input = PatchUpstreamInput {
                    provider: as_string(args, "provider").map(str::to_string),
                    name: as_string(args, "name").map(str::to_string),
                    prefix: args.get("prefix").cloned(),
                    api_key: as_string(args, "apiKey").map(str::to_string),
                    api_keys: as_string_array(args, "apiKeys"),
                    raw_keys: as_string(args, "rawKeys").map(str::to_string),
                    key_entries,
                    base_url: args.get("baseUrl").cloned(),
                    is_active: args.get("isActive").and_then(Value::as_bool),
                    round_robin: args.get("roundRobin").and_then(Value::as_bool),
                    weight: args.get("weight").and_then(Value::as_f64),
                    follow_upstream: args.get("followUpstream").and_then(Value::as_bool),
                    models: args.get("models").and_then(Value::as_array).cloned(),
                };
                match upstream_service::patch_upstream(&state.db, id, input).await {
                    Ok(PatchUpstreamOutcome::NotFound) => {
                        McpToolResult::error("Upstream not found")
                    }
                    Ok(PatchUpstreamOutcome::Success(row)) => {
                        let row = *row;
                        let parsed = parse_upstream(&row);
                        McpToolResult::ok(pretty(&json!({
                            "success": true,
                            "upstream": masked_upstream(&row, &parsed),
                        })))
                    }
                    Err(error) => McpToolResult::error(error.message),
                }
            }

            Self::DeleteUpstream => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                match upstream_service::delete_upstream_by_id(&state.db, id).await {
                    Ok(true) => McpToolResult::ok(pretty(&json!({ "success": true }))),
                    Ok(false) => McpToolResult::error("Upstream key not found"),
                    Err(error) => McpToolResult::error(error.message),
                }
            }

            Self::TestUpstream => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                let key_id = as_string(args, "keyId");
                match tokio::time::timeout(
                    Duration::from_secs(NETWORK_TIMEOUT_SECS),
                    upstream_service::test_upstream(&state.db, &state.http, id, key_id),
                )
                .await
                {
                    Err(_) => McpToolResult::error("Upstream test timed out after 30s"),
                    Ok(Err(error)) => McpToolResult::error(error.message),
                    Ok(Ok(TestUpstreamOutcome::NotFound)) => {
                        McpToolResult::error("Upstream not found")
                    }
                    Ok(Ok(TestUpstreamOutcome::KeyNotFound)) => {
                        McpToolResult::error("Key not found in pool")
                    }
                    Ok(Ok(TestUpstreamOutcome::NoKey)) => {
                        McpToolResult::error("No API key configured or active for this upstream")
                    }
                    Ok(Ok(TestUpstreamOutcome::Success(tested))) => {
                        let mut object = tested.result.as_object().cloned().unwrap_or_default();
                        if let Some(key_id) = tested.key_id {
                            object.insert("keyId".into(), json!(key_id));
                            object.insert(
                                "keyName".into(),
                                json!(tested.key_name.unwrap_or_default()),
                            );
                        }
                        McpToolResult::ok(pretty(&Value::Object(object)))
                    }
                }
            }

            Self::FetchUpstreamModels => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                match tokio::time::timeout(
                    Duration::from_secs(NETWORK_TIMEOUT_SECS),
                    upstream_service::fetch_upstream_models(&state.db, &state.http, id),
                )
                .await
                {
                    Err(_) => McpToolResult::error("Fetching upstream models timed out after 30s"),
                    Ok(Err(error)) => McpToolResult::error(error.message),
                    Ok(Ok(FetchModelsOutcome::NotFound)) => {
                        McpToolResult::error("Upstream not found")
                    }
                    Ok(Ok(FetchModelsOutcome::NoKey)) => {
                        McpToolResult::error("No API key configured for this upstream")
                    }
                    Ok(Ok(FetchModelsOutcome::Failed(error))) => McpToolResult::error(error),
                    Ok(Ok(FetchModelsOutcome::Success(models))) => {
                        let enabled_count = models
                            .iter()
                            .filter(|model| upstream_service::model_enabled(model))
                            .count();
                        McpToolResult::ok(pretty(&json!({
                            "success": true,
                            "models": models,
                            "count": models.len(),
                            "enabledCount": enabled_count,
                        })))
                    }
                }
            }

            Self::AddUpstreamKeys => {
                let Some(id) = as_string(args, "id") else {
                    return McpToolResult::error("id is required");
                };
                let keys = as_string_array(args, "keys");
                if keys
                    .as_ref()
                    .map(|keys| keys.len() > MAX_KEYS)
                    .unwrap_or(false)
                {
                    return McpToolResult::error(format!(
                        "keys must contain at most {MAX_KEYS} entries"
                    ));
                }
                let key_entries = match parse_key_entries(args) {
                    Ok(entries) => entries,
                    Err(error) => return McpToolResult::error(error),
                };
                let input = AddKeysInput {
                    key: as_string(args, "key").map(str::to_string),
                    name: as_string(args, "name").map(str::to_string),
                    is_active: args.get("isActive").and_then(Value::as_bool),
                    keys,
                    raw_keys: as_string(args, "rawKeys").map(str::to_string),
                    key_entries,
                };
                match upstream_service::add_upstream_keys(&state.db, id, input).await {
                    Ok(AddKeysOutcome::Success(payload)) => McpToolResult::ok(pretty(&payload)),
                    Ok(AddKeysOutcome::NotFound) => McpToolResult::error("Upstream not found"),
                    Ok(AddKeysOutcome::FollowUpstream) => McpToolResult::error(
                        "Follow Upstream is a zero-key pass-through provider and cannot accept API keys.",
                    ),
                    Ok(AddKeysOutcome::NoValidKeys) => {
                        McpToolResult::error("No valid keys provided to add")
                    }
                    Err(error) => McpToolResult::error(error.message),
                }
            }

            Self::DeleteUpstreamKey => {
                let (Some(id), Some(key_id)) = (as_string(args, "id"), as_string(args, "keyId"))
                else {
                    return McpToolResult::error("id and keyId are required");
                };
                match upstream_service::delete_upstream_key(&state.db, id, key_id).await {
                    Ok(DeleteKeyOutcome::Success(payload)) => McpToolResult::ok(pretty(&payload)),
                    Ok(DeleteKeyOutcome::NotFound) => McpToolResult::error("Upstream not found"),
                    Ok(DeleteKeyOutcome::KeyNotFound) => {
                        McpToolResult::error("Key not found in pool")
                    }
                    Err(error) => McpToolResult::error(error.message),
                }
            }
        }
    }
}

fn id_schema() -> Value {
    json!({ "type": "string", "minLength": 1, "description": "Upstream id" })
}

fn key_entries_schema() -> Value {
    json!({
        "type": "array",
        "items": {
            "type": "object",
            "properties": {
                "id": { "type": "string" },
                "name": { "type": "string" },
                "key": { "type": "string" },
                "isActive": { "type": "boolean" },
                "createdAt": { "type": "integer" },
                "refreshToken": { "type": "string" },
                "expiresAt": { "type": "integer" },
            },
            "additionalProperties": false,
        },
    })
}

fn parse_key_entries(args: &Map<String, Value>) -> Result<Option<Vec<KeyEntryInput>>, String> {
    match args.get("keyEntries") {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Array(items)) => {
            let mut entries = Vec::with_capacity(items.len());
            for item in items {
                entries.push(
                    serde_json::from_value(item.clone())
                        .map_err(|error| format!("invalid keyEntries entry: {error}"))?,
                );
            }
            Ok(Some(entries))
        }
        Some(_) => Err("keyEntries must be an array".to_string()),
    }
}

/// Public view of an upstream with `apiKey` and every key-pool entry masked.
fn masked_upstream(row: &UpstreamKey, parsed: &ParsedUpstream) -> Value {
    json!({
        "id": row.id,
        "provider": row.provider,
        "name": row.name,
        "prefix": row.prefix,
        "baseUrl": row.base_url,
        "isActive": row.is_active != 0,
        "roundRobin": row.round_robin != 0,
        "weight": row.weight,
        "followUpstream": parsed.is_follow,
        "createdAt": row.created_at,
        "updatedAt": row.updated_at,
        "apiKey": if parsed.is_follow { String::new() } else { mask_key(&parsed.first_key) },
        "apiKeys": parsed.entries.iter().map(|entry| mask_key(&entry.key)).collect::<Vec<_>>(),
        "keyEntries": masked(&parsed.entries),
        "totalKeysCount": parsed.entries.len(),
        "activeKeysCount": parsed.active_indexes.len(),
        "models": parsed.models,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Config;
    use crate::features::providers::repo as upstream_repo;
    use crate::features::providers::service as upstream_service;
    use crate::platform::db::models::UpstreamKey;
    use crate::platform::db::Databases;
    use serde_json::Value;
    use tempfile::tempdir;

    async fn test_state() -> (AppState, tempfile::TempDir) {
        let dir = tempdir().unwrap();
        let mut config = Config::from_env();
        config.db_path = dir.path().join("router.db").to_string_lossy().into_owned();
        config.jwt_secret = String::new();
        let databases = Databases::initialize(&config).await.unwrap();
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

    async fn call(tool: UpstreamsTool, state: &AppState, value: Value) -> McpToolResult {
        tool.call(state, &admin(), &args(value)).await
    }

    async fn only_upstream(state: &AppState) -> UpstreamKey {
        upstream_repo::list_upstreams(&state.db.read)
            .await
            .unwrap()
            .into_iter()
            .next()
            .expect("upstream row")
    }

    #[tokio::test]
    async fn create_get_add_delete_key_update_delete_lifecycle() {
        let (state, _dir) = test_state().await;

        // create
        let created = call(
            UpstreamsTool::CreateUpstream,
            &state,
            json!({
                "provider": "openai",
                "name": "Primary",
                "apiKey": "sk-first-secret-1234567890",
                "baseUrl": "https://api.example.com/v1",
                "weight": 3,
            }),
        )
        .await;
        assert!(!created.is_error, "{}", created.text);
        assert!(!created.text.contains("sk-first-secret-1234567890"));
        let row = only_upstream(&state).await;
        assert_eq!(row.name, "Primary");
        assert_eq!(row.weight, 3);

        // get is masked
        let got = call(UpstreamsTool::GetUpstream, &state, json!({ "id": row.id })).await;
        assert!(!got.is_error, "{}", got.text);
        assert!(!got.text.contains("sk-first-secret-1234567890"));
        assert!(got.text.contains("sk-fir...7890"));
        let got: Value = serde_json::from_str(&got.text).unwrap();
        assert_eq!(got["totalKeysCount"], Value::from(1));
        for entry in got["apiKeys"].as_array().unwrap() {
            assert!(entry.as_str().unwrap().contains("..."));
        }

        // add two keys
        let added = call(
            UpstreamsTool::AddUpstreamKeys,
            &state,
            json!({ "id": row.id, "keys": ["sk-second-secret-abcdefgh", "sk-third-secret-ijklmnop"] }),
        )
        .await;
        assert!(!added.is_error, "{}", added.text);
        assert!(!added.text.contains("sk-second-secret-abcdefgh"));
        let added: Value = serde_json::from_str(&added.text).unwrap();
        assert_eq!(added["addedCount"], Value::from(2));
        assert_eq!(added["totalKeysCount"], Value::from(3));

        // delete one key by id
        let row = only_upstream(&state).await;
        let entries =
            upstream_service::parse_upstream_key_entries(row.api_keys.as_deref(), &row.api_key);
        let second = entries
            .iter()
            .find(|entry| entry.key == "sk-second-secret-abcdefgh")
            .unwrap();
        let deleted = call(
            UpstreamsTool::DeleteUpstreamKey,
            &state,
            json!({ "id": row.id, "keyId": second.id }),
        )
        .await;
        assert!(!deleted.is_error, "{}", deleted.text);
        let deleted: Value = serde_json::from_str(&deleted.text).unwrap();
        assert_eq!(deleted["totalKeysCount"], Value::from(2));

        // update
        let updated = call(
            UpstreamsTool::UpdateUpstream,
            &state,
            json!({ "id": row.id, "name": "Renamed", "weight": 7, "isActive": false }),
        )
        .await;
        assert!(!updated.is_error, "{}", updated.text);
        let row = only_upstream(&state).await;
        assert_eq!(row.name, "Renamed");
        assert_eq!(row.weight, 7);
        assert_eq!(row.is_active, 0);
        assert!(!updated.text.contains("sk-first-secret-1234567890"));

        // delete
        let deleted = call(
            UpstreamsTool::DeleteUpstream,
            &state,
            json!({ "id": row.id }),
        )
        .await;
        assert!(!deleted.is_error, "{}", deleted.text);
        assert!(upstream_repo::list_upstreams(&state.db.read)
            .await
            .unwrap()
            .is_empty());
    }

    #[tokio::test]
    async fn network_tools_only_hit_local_error_paths() {
        let (state, _dir) = test_state().await;

        // Missing required id arguments.
        assert_eq!(
            call(UpstreamsTool::TestUpstream, &state, json!({}))
                .await
                .text,
            "id is required"
        );
        assert_eq!(
            call(UpstreamsTool::FetchUpstreamModels, &state, json!({}))
                .await
                .text,
            "id is required"
        );

        // Unknown upstream is rejected before any network call.
        assert_eq!(
            call(
                UpstreamsTool::TestUpstream,
                &state,
                json!({ "id": "missing" })
            )
            .await
            .text,
            "Upstream not found"
        );
        assert_eq!(
            call(
                UpstreamsTool::FetchUpstreamModels,
                &state,
                json!({ "id": "missing" })
            )
            .await
            .text,
            "Upstream not found"
        );

        // Configured upstream without keys is rejected before any network call.
        let row = UpstreamKey {
            id: "up_nokey".to_string(),
            provider: "openai".to_string(),
            name: "No Key".to_string(),
            prefix: None,
            api_key: String::new(),
            api_keys: Some("[]".to_string()),
            models: None,
            base_url: None,
            is_active: 1,
            round_robin: 1,
            weight: 1,
            follow_upstream: 0,
            created_at: 1,
            updated_at: 1,
        };
        upstream_repo::insert_upstream(&state.db.write, &row)
            .await
            .unwrap();
        assert_eq!(
            call(UpstreamsTool::TestUpstream, &state, json!({ "id": row.id }))
                .await
                .text,
            "No API key configured or active for this upstream"
        );
        assert_eq!(
            call(
                UpstreamsTool::FetchUpstreamModels,
                &state,
                json!({ "id": row.id })
            )
            .await
            .text,
            "No API key configured for this upstream"
        );

        // Key-pool cap is enforced before touching the network.
        let keys: Vec<String> = (0..51).map(|index| format!("sk-{index:04}")).collect();
        let result = call(
            UpstreamsTool::AddUpstreamKeys,
            &state,
            json!({ "id": row.id, "keys": keys }),
        )
        .await;
        assert!(result.is_error);
        assert!(result.text.contains("at most 50"));
    }

    #[tokio::test]
    async fn non_admin_callers_are_rejected() {
        let (state, _dir) = test_state().await;
        let auth = ToolAuth::default();
        let result = UpstreamsTool::CreateUpstream
            .call(
                &state,
                &auth,
                &args(json!({ "provider": "openai", "name": "x" })),
            )
            .await;
        assert!(result.is_error);
        assert_eq!(result.text, UNAUTHORIZED_UPSTREAM);
    }
}
