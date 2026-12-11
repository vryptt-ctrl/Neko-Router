//! Runtime settings and housekeeping tools.

use serde_json::{json, Map, Value};

use super::schema::{as_bool, as_i64, object_schema, pretty};
use super::{McpToolResult, ToolAuth};
use crate::services::optimizer::{self, OptimizationPatch};
use crate::services::telemetry;
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AdminTool {
    SystemInfo,
    GetSettings,
    UpdateSettings,
    ClearCache,
    ClearTelemetryErrors,
}

impl AdminTool {
    pub fn all() -> Vec<Self> {
        vec![
            Self::SystemInfo,
            Self::GetSettings,
            Self::UpdateSettings,
            Self::ClearCache,
            Self::ClearTelemetryErrors,
        ]
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::SystemInfo => "system_info",
            Self::GetSettings => "get_settings",
            Self::UpdateSettings => "update_settings",
            Self::ClearCache => "clear_cache",
            Self::ClearTelemetryErrors => "clear_telemetry_errors",
        }
    }

    pub fn description(&self) -> &'static str {
        match self {
            Self::SystemInfo => "Runtime version, uptime, memory and database size.",
            Self::GetSettings => "Read the global optimization settings.",
            Self::UpdateSettings => {
                "Patch one or more global optimization settings and return the updated settings."
            }
            Self::ClearCache => {
                "Delete every entry from the response cache and report how many were removed."
            }
            Self::ClearTelemetryErrors => {
                "Delete telemetry logs with an error status and report how many were removed."
            }
        }
    }

    pub fn input_schema(&self) -> Value {
        match self {
            Self::SystemInfo
            | Self::GetSettings
            | Self::ClearCache
            | Self::ClearTelemetryErrors => object_schema(json!({}), &[]),
            Self::UpdateSettings => object_schema(
                json!({
                    "cacheEnabled": {
                        "type": "boolean",
                        "description": "Enable the exact response cache",
                    },
                    "rtkCompression": {
                        "type": "boolean",
                        "description": "Collapse whitespace and repeated lines in prompts",
                    },
                    "cavemanMode": {
                        "type": "boolean",
                        "description": "Append a brevity directive to the prompt",
                    },
                    "minifyPrompt": {
                        "type": "boolean",
                        "description": "Trim line ends and collapse blank lines in prompts",
                    },
                    "cacheTtlSeconds": {
                        "type": "integer",
                        "minimum": 60,
                        "description": "Response cache TTL in seconds (minimum 60)",
                    },
                    "httpsOnly": {
                        "type": "boolean",
                        "description": "Reject plain HTTP requests on proxy routes",
                    },
                    "requestTimeoutSeconds": {
                        "type": "integer",
                        "minimum": 0,
                        "description": "Upstream request timeout; 0 disables it",
                    },
                    "modelPrefixEnabled": {
                        "type": "boolean",
                        "description": "Keep the provider prefix on model names",
                    },
                    "defaultContextWindow": {
                        "type": "integer",
                        "minimum": 1024,
                        "maximum": 10000000,
                        "description": "Fallback context window when a model has no metadata",
                    },
                }),
                &[],
            ),
        }
    }

    pub fn annotations(&self) -> Value {
        match self {
            Self::SystemInfo | Self::GetSettings => json!({
                "readOnlyHint": true,
                "destructiveHint": false,
                "idempotentHint": true,
                "openWorldHint": false,
            }),
            Self::UpdateSettings => json!({
                "readOnlyHint": false,
                "destructiveHint": false,
                "idempotentHint": true,
                "openWorldHint": false,
            }),
            Self::ClearCache | Self::ClearTelemetryErrors => json!({
                "readOnlyHint": false,
                "destructiveHint": true,
                "idempotentHint": true,
                "openWorldHint": false,
            }),
        }
    }

    pub async fn call(
        &self,
        state: &AppState,
        auth: &ToolAuth,
        args: &Map<String, Value>,
    ) -> McpToolResult {
        if !auth.can_admin() {
            return McpToolResult::error("Admin access required");
        }
        match self {
            Self::SystemInfo => {
                let db_size = std::fs::metadata(&state.config.db_path)
                    .map(|meta| meta.len())
                    .unwrap_or(0);
                McpToolResult::ok(pretty(&json!({
                    "version": env!("CARGO_PKG_VERSION"),
                    "uptimeSeconds": state.started_at.elapsed().as_secs(),
                    "memory": { "rssMb": rss_mb() },
                    "dbSizeBytes": db_size,
                    "activeRequests": state.active_requests.active_count(),
                })))
            }
            Self::GetSettings => {
                let settings = optimizer::get_settings(&state.db.read).await;
                McpToolResult::ok(pretty(&json!(settings)))
            }
            Self::UpdateSettings => {
                let patch = OptimizationPatch {
                    cache_enabled: as_bool(args, "cacheEnabled"),
                    rtk_compression: as_bool(args, "rtkCompression"),
                    caveman_mode: as_bool(args, "cavemanMode"),
                    minify_prompt: as_bool(args, "minifyPrompt"),
                    cache_ttl_seconds: as_i64(args, "cacheTtlSeconds").map(|value| value as f64),
                    https_only: as_bool(args, "httpsOnly"),
                    request_timeout_seconds: as_i64(args, "requestTimeoutSeconds")
                        .map(|value| value as f64),
                    model_prefix_enabled: as_bool(args, "modelPrefixEnabled"),
                    default_context_window: as_i64(args, "defaultContextWindow")
                        .map(|value| value as f64),
                };
                match optimizer::update_settings(&state.db.write, patch).await {
                    Ok(settings) => McpToolResult::ok(pretty(&json!(settings))),
                    Err(error) => McpToolResult::error(error.to_string()),
                }
            }
            Self::ClearCache => match optimizer::clear_response_cache(&state.db.write).await {
                Ok(cleared) => McpToolResult::ok(pretty(&json!({ "cleared": cleared }))),
                Err(error) => McpToolResult::error(error.to_string()),
            },
            Self::ClearTelemetryErrors => match telemetry::delete_error_logs(&state.db.write).await
            {
                Ok(deleted) => {
                    McpToolResult::ok(pretty(&json!({ "success": true, "deleted": deleted })))
                }
                Err(error) => McpToolResult::error(error.to_string()),
            },
        }
    }
}

fn rss_mb() -> f64 {
    let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
    for line in status.lines() {
        if let Some(value) = line.strip_prefix("VmRSS:") {
            let kb: f64 = value
                .trim()
                .trim_end_matches(" kB")
                .trim()
                .parse()
                .unwrap_or(0.0);
            return (kb / 1024.0 * 100.0).round() / 100.0;
        }
    }
    0.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Config;
    use crate::db::Databases;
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

    fn parse(result: &McpToolResult) -> Value {
        assert!(!result.is_error, "{}", result.text);
        serde_json::from_str(&result.text).unwrap()
    }

    async fn insert_cache_row(state: &AppState, hash: &str) {
        sqlx::query(
            "INSERT INTO response_cache
             (hash, provider, model, response_json, created_at, expires_at)
             VALUES (?, 'openai', 'gpt-4o', '{}', 1, 9999999999999)",
        )
        .bind(hash)
        .execute(&state.db.write)
        .await
        .unwrap();
    }

    async fn insert_log(state: &AppState, id: &str, status_code: i64) {
        sqlx::query(
            "INSERT INTO telemetry_logs
             (id, provider, endpoint, model, status_code, created_at)
             VALUES (?, 'openai', '/v1/chat/completions', 'gpt-4o', ?, 1)",
        )
        .bind(id)
        .bind(status_code)
        .execute(&state.db.write)
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn get_settings_returns_defaults() {
        let (state, _dir) = test_state().await;
        let result = AdminTool::GetSettings
            .call(&state, &admin(), &Map::new())
            .await;
        let settings = parse(&result);
        assert_eq!(settings["cacheEnabled"], true);
        assert_eq!(settings["rtkCompression"], false);
        assert_eq!(settings["cavemanMode"], false);
        assert_eq!(settings["minifyPrompt"], false);
        assert_eq!(settings["cacheTtlSeconds"], 3600);
        assert_eq!(settings["httpsOnly"], false);
        assert_eq!(settings["requestTimeoutSeconds"], 0);
        assert_eq!(settings["modelPrefixEnabled"], true);
    }

    #[tokio::test]
    async fn update_settings_patches_a_field_and_persists() {
        let (state, _dir) = test_state().await;
        let args = json!({ "cavemanMode": true, "cacheTtlSeconds": 120 })
            .as_object()
            .unwrap()
            .clone();

        let updated = parse(
            &AdminTool::UpdateSettings
                .call(&state, &admin(), &args)
                .await,
        );
        assert_eq!(updated["cavemanMode"], true);
        assert_eq!(updated["cacheTtlSeconds"], 120);
        // Untouched fields keep their defaults.
        assert_eq!(updated["cacheEnabled"], true);

        let reread = parse(
            &AdminTool::GetSettings
                .call(&state, &admin(), &Map::new())
                .await,
        );
        assert_eq!(reread["cavemanMode"], true);
        assert_eq!(reread["cacheTtlSeconds"], 120);
    }

    #[tokio::test]
    async fn clear_cache_returns_a_count() {
        let (state, _dir) = test_state().await;
        insert_cache_row(&state, "a").await;
        insert_cache_row(&state, "b").await;

        let result = AdminTool::ClearCache
            .call(&state, &admin(), &Map::new())
            .await;
        assert_eq!(parse(&result)["cleared"], 2);

        let remaining: i64 = sqlx::query_scalar("SELECT count(*) FROM response_cache")
            .fetch_one(&state.db.read)
            .await
            .unwrap();
        assert_eq!(remaining, 0);
    }

    #[tokio::test]
    async fn clear_telemetry_errors_returns_a_count() {
        let (state, _dir) = test_state().await;
        insert_log(&state, "ok", 200).await;
        insert_log(&state, "bad", 400).await;
        insert_log(&state, "worse", 500).await;

        let result = AdminTool::ClearTelemetryErrors
            .call(&state, &admin(), &Map::new())
            .await;
        let payload = parse(&result);
        assert_eq!(payload["success"], true);
        assert_eq!(payload["deleted"], 2);

        let remaining: i64 = sqlx::query_scalar("SELECT count(*) FROM telemetry_logs")
            .fetch_one(&state.db.read)
            .await
            .unwrap();
        assert_eq!(remaining, 1);
    }

    #[tokio::test]
    async fn admin_tools_require_admin_access() {
        let (state, _dir) = test_state().await;
        let anonymous = ToolAuth::default();
        for tool in AdminTool::all() {
            let result = tool.call(&state, &anonymous, &Map::new()).await;
            assert!(result.is_error, "{}", tool.name());
            assert_eq!(result.text, "Admin access required", "{}", tool.name());
        }
    }
}
