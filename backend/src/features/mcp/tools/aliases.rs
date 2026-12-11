//! Public model alias tools.

use serde_json::{json, Map, Value};

use super::schema::{as_bool, as_string, object_schema, pretty};
use super::{McpToolResult, ToolAuth};
use crate::features::models::aliases::{
    self as alias_service, AliasView, UpdateInput, UpsertInput,
};
use crate::features::models::aliases_repo as alias_repo;
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AliasTool {
    ListModelAliases,
    CreateModelAlias,
    UpdateModelAlias,
    DeleteModelAlias,
}

impl AliasTool {
    pub fn all() -> Vec<Self> {
        vec![
            Self::ListModelAliases,
            Self::CreateModelAlias,
            Self::UpdateModelAlias,
            Self::DeleteModelAlias,
        ]
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::ListModelAliases => "list_model_aliases",
            Self::CreateModelAlias => "create_model_alias",
            Self::UpdateModelAlias => "update_model_alias",
            Self::DeleteModelAlias => "delete_model_alias",
        }
    }

    pub fn description(&self) -> &'static str {
        match self {
            Self::ListModelAliases => "List public model aliases and their targets.",
            Self::CreateModelAlias => {
                "Create or update a public model alias pointing at a real model id."
            }
            Self::UpdateModelAlias => {
                "Update a public model alias target, description or enabled state."
            }
            Self::DeleteModelAlias => "Delete a public model alias.",
        }
    }

    pub fn input_schema(&self) -> Value {
        match self {
            Self::ListModelAliases => object_schema(json!({}), &[]),
            Self::CreateModelAlias => object_schema(
                json!({
                    "alias": { "type": "string", "minLength": 1, "description": "Public name, e.g. fast-chat" },
                    "target": { "type": "string", "minLength": 1, "description": "Real model id" },
                    "description": { "type": "string" },
                }),
                &["alias", "target"],
            ),
            Self::UpdateModelAlias => object_schema(
                json!({
                    "alias": { "type": "string", "minLength": 1, "description": "Public alias name" },
                    "target": { "type": "string", "minLength": 1, "description": "Real model id" },
                    "description": { "type": "string" },
                    "enabled": { "type": "boolean", "description": "Whether the alias resolves" },
                }),
                &["alias"],
            ),
            Self::DeleteModelAlias => object_schema(
                json!({ "alias": { "type": "string", "minLength": 1 } }),
                &["alias"],
            ),
        }
    }

    pub fn annotations(&self) -> Value {
        json!({
            "readOnlyHint": matches!(self, Self::ListModelAliases),
            "destructiveHint": matches!(self, Self::DeleteModelAlias),
            "idempotentHint": !matches!(self, Self::CreateModelAlias),
            "openWorldHint": false,
        })
    }

    pub async fn call(
        &self,
        state: &AppState,
        _auth: &ToolAuth,
        args: &Map<String, Value>,
    ) -> McpToolResult {
        match self {
            Self::ListModelAliases => match alias_repo::list_aliases(&state.db.read).await {
                Ok(rows) => {
                    let aliases: Vec<AliasView> = rows.iter().map(AliasView::from).collect();
                    McpToolResult::ok(serde_json::to_string_pretty(&aliases).unwrap_or_default())
                }
                Err(error) => McpToolResult::error(error.to_string()),
            },
            Self::CreateModelAlias => {
                let (Some(alias), Some(target)) =
                    (as_string(args, "alias"), as_string(args, "target"))
                else {
                    return McpToolResult::error("alias and target are required");
                };
                let description =
                    as_string(args, "description").map(|value| Some(value.to_string()));
                match alias_service::upsert(
                    &state.db,
                    UpsertInput {
                        alias: alias.to_string(),
                        target: target.to_string(),
                        description,
                        enabled: None,
                    },
                )
                .await
                {
                    Ok(alias_service::AliasWrite::Success(alias)) => McpToolResult::ok(pretty(
                        &serde_json::to_value(alias).unwrap_or(Value::Null),
                    )),
                    Ok(alias_service::AliasWrite::Invalid(error)) => McpToolResult::error(error),
                    Ok(alias_service::AliasWrite::NotFound) => {
                        McpToolResult::error("Alias not found")
                    }
                    Err(error) => McpToolResult::error(error.message),
                }
            }
            Self::UpdateModelAlias => {
                let Some(alias) = as_string(args, "alias") else {
                    return McpToolResult::error("alias is required");
                };
                match alias_service::update(
                    &state.db,
                    alias,
                    UpdateInput {
                        target: as_string(args, "target").map(str::to_string),
                        description: as_string(args, "description")
                            .map(|value| Some(value.to_string())),
                        enabled: as_bool(args, "enabled"),
                    },
                )
                .await
                {
                    Ok(alias_service::AliasWrite::Success(alias)) => McpToolResult::ok(pretty(
                        &serde_json::to_value(alias).unwrap_or(Value::Null),
                    )),
                    Ok(alias_service::AliasWrite::Invalid(error)) => McpToolResult::error(error),
                    Ok(alias_service::AliasWrite::NotFound) => {
                        McpToolResult::error("Alias not found")
                    }
                    Err(error) => McpToolResult::error(error.message),
                }
            }
            Self::DeleteModelAlias => {
                let Some(alias) = as_string(args, "alias") else {
                    return McpToolResult::error("alias is required");
                };
                match alias_service::delete(&state.db, alias).await {
                    Ok(true) => McpToolResult::ok(format!("Alias \"{alias}\" deleted")),
                    Ok(false) => McpToolResult::error(format!("Alias \"{alias}\" not found")),
                    Err(error) => McpToolResult::error(error.message),
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Config;
    use crate::platform::db::Databases;
    use serde_json::json;
    use tempfile::tempdir;

    async fn test_state() -> (AppState, tempfile::TempDir) {
        let dir = tempdir().unwrap();
        let mut config = Config::from_env();
        config.db_path = dir.path().join("router.db").to_string_lossy().into_owned();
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

    async fn seed_alias(state: &AppState) {
        let outcome = alias_service::upsert(
            &state.db,
            UpsertInput {
                alias: "fast-chat".to_string(),
                target: "gpt-4o".to_string(),
                description: Some(Some("original".to_string())),
                enabled: Some(true),
            },
        )
        .await
        .unwrap();
        assert!(matches!(outcome, alias_service::AliasWrite::Success(_)));
    }

    #[tokio::test]
    async fn update_changes_target_description_and_enabled() {
        let (state, _dir) = test_state().await;
        seed_alias(&state).await;

        let args = json!({
            "alias": "fast-chat",
            "target": "claude-3",
            "description": "updated",
            "enabled": false,
        });
        let result = AliasTool::UpdateModelAlias
            .call(&state, &admin(), args.as_object().unwrap())
            .await;
        assert!(!result.is_error, "{}", result.text);

        let view: Value = serde_json::from_str(&result.text).unwrap();
        assert_eq!(view["alias"], "fast-chat");
        assert_eq!(view["target"], "claude-3");
        assert_eq!(view["description"], "updated");
        assert_eq!(view["enabled"], 0);
    }

    #[tokio::test]
    async fn update_unknown_alias_returns_error() {
        let (state, _dir) = test_state().await;

        let args = json!({ "alias": "missing", "enabled": true });
        let result = AliasTool::UpdateModelAlias
            .call(&state, &admin(), args.as_object().unwrap())
            .await;
        assert!(result.is_error);
        assert_eq!(result.text, "Alias not found");
    }
}
