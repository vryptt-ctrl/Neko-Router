//! Telemetry and request-log tools.

use serde_json::{json, Map, Value};

use super::schema::{as_i64, as_string, clamp_limit, clamp_offset, object_schema, pretty};
use super::{McpToolResult, ToolAuth};
use crate::features::telemetry::repo;
use crate::features::telemetry::service::{self as telemetry, TelemetryStatsOptions};
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TelemetryTool {
    TelemetryStats,
    ListTelemetryLogs,
    ListToolLogs,
    GetActiveRequests,
}

impl TelemetryTool {
    pub fn all() -> Vec<Self> {
        vec![
            Self::TelemetryStats,
            Self::ListTelemetryLogs,
            Self::ListToolLogs,
            Self::GetActiveRequests,
        ]
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::TelemetryStats => "telemetry_stats",
            Self::ListTelemetryLogs => "list_telemetry_logs",
            Self::ListToolLogs => "list_tool_logs",
            Self::GetActiveRequests => "get_active_requests",
        }
    }

    pub fn description(&self) -> &'static str {
        match self {
            Self::TelemetryStats => {
                "Aggregated request, token and cost statistics for a time window."
            }
            Self::ListTelemetryLogs => "Recent request telemetry logs, newest first.",
            Self::ListToolLogs => {
                "Recent tool invocation logs, newest first, optionally filtered by tool type."
            }
            Self::GetActiveRequests => {
                "In-flight request count and currently active upstream key ids."
            }
        }
    }

    pub fn input_schema(&self) -> Value {
        match self {
            Self::TelemetryStats => object_schema(
                json!({
                    "hours": {
                        "type": "integer",
                        "minimum": 0,
                        "description": "Window in hours. 0 = all time; omitted = last 24 hours",
                    },
                }),
                &[],
            ),
            Self::ListTelemetryLogs => object_schema(
                json!({
                    "limit": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 100,
                        "description": "Page size, default 50 (clamped to 1..100)",
                    },
                    "offset": {
                        "type": "integer",
                        "minimum": 0,
                        "description": "Rows to skip, default 0",
                    },
                }),
                &[],
            ),
            Self::ListToolLogs => object_schema(
                json!({
                    "limit": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 100,
                        "description": "Page size, default 50 (clamped to 1..100)",
                    },
                    "offset": {
                        "type": "integer",
                        "minimum": 0,
                        "description": "Rows to skip, default 0",
                    },
                    "type": {
                        "type": "string",
                        "enum": ["search", "fetch"],
                        "description": "Optional tool type filter",
                    },
                }),
                &[],
            ),
            Self::GetActiveRequests => object_schema(json!({}), &[]),
        }
    }

    pub fn annotations(&self) -> Value {
        json!({
            "readOnlyHint": true,
            "destructiveHint": false,
            "idempotentHint": true,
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
            Self::TelemetryStats => {
                let hours = as_i64(args, "hours");
                let options = match hours {
                    None => TelemetryStatsOptions {
                        time_range_ms: Some(24 * 60 * 60 * 1000),
                        since: None,
                        all: false,
                    },
                    Some(hours) if hours <= 0 => TelemetryStatsOptions {
                        time_range_ms: None,
                        since: None,
                        all: true,
                    },
                    Some(hours) => TelemetryStatsOptions {
                        time_range_ms: Some(hours * 3_600_000),
                        since: None,
                        all: false,
                    },
                };
                match telemetry::stats(&state.db.read, &state.active_requests, options).await {
                    Ok(stats) => McpToolResult::ok(pretty(&stats)),
                    Err(error) => McpToolResult::error(error.to_string()),
                }
            }
            Self::ListTelemetryLogs => {
                let limit = clamp_limit(as_i64(args, "limit"));
                let offset = clamp_offset(as_i64(args, "offset"));
                match repo::recent_logs(&state.db.read, limit, offset).await {
                    Ok(logs) => McpToolResult::ok(pretty(&json!({ "logs": logs }))),
                    Err(error) => McpToolResult::error(error.to_string()),
                }
            }
            Self::ListToolLogs => {
                let limit = clamp_limit(as_i64(args, "limit"));
                let offset = clamp_offset(as_i64(args, "offset"));
                let tool_type = match as_string(args, "type") {
                    Some("search") => Some("search"),
                    Some("fetch") => Some("fetch"),
                    _ => None,
                };
                match repo::recent_tool_logs(&state.db.read, limit, offset, tool_type).await {
                    Ok(logs) => McpToolResult::ok(pretty(&json!({ "logs": logs }))),
                    Err(error) => McpToolResult::error(error.to_string()),
                }
            }
            Self::GetActiveRequests => {
                // Prune stale entries first so `count` matches the ids.
                let active_upstream_ids = state.active_requests.active_upstream_ids();
                let count = state.active_requests.active_count();
                McpToolResult::ok(pretty(&json!({
                    "count": count,
                    "activeUpstreamIds": active_upstream_ids,
                })))
            }
        }
    }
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

    async fn insert_telemetry_log(state: &AppState, id: &str, created_at: i64) {
        sqlx::query(
            "INSERT INTO telemetry_logs
             (id, provider, endpoint, model, status_code, created_at)
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(id)
        .bind("openai")
        .bind("/v1/chat/completions")
        .bind("gpt-4o")
        .bind(200i64)
        .bind(created_at)
        .execute(&state.db.write)
        .await
        .unwrap();
    }

    async fn insert_tool_log(state: &AppState, id: &str, tool_type: &str, created_at: i64) {
        sqlx::query(
            "INSERT INTO tool_logs (id, tool_type, status_code, created_at)
             VALUES (?, ?, ?, ?)",
        )
        .bind(id)
        .bind(tool_type)
        .bind(200i64)
        .bind(created_at)
        .execute(&state.db.write)
        .await
        .unwrap();
    }

    async fn call(tool: TelemetryTool, state: &AppState, args: Value) -> Value {
        let result = tool
            .call(state, &ToolAuth::default(), args.as_object().unwrap())
            .await;
        assert!(!result.is_error, "{}", result.text);
        serde_json::from_str(&result.text).unwrap()
    }

    fn ids(logs: &Value) -> Vec<String> {
        logs["logs"]
            .as_array()
            .unwrap()
            .iter()
            .map(|log| log["id"].as_str().unwrap().to_string())
            .collect()
    }

    #[test]
    fn schemas_expose_pagination_and_tool_type_enum() {
        let logs = TelemetryTool::ListTelemetryLogs.input_schema();
        assert_eq!(logs["additionalProperties"], false);
        assert_eq!(logs["properties"]["limit"]["type"], "integer");
        assert_eq!(logs["properties"]["offset"]["type"], "integer");

        let tool_logs = TelemetryTool::ListToolLogs.input_schema();
        assert_eq!(
            tool_logs["properties"]["type"]["enum"],
            json!(["search", "fetch"])
        );

        let active = TelemetryTool::GetActiveRequests.input_schema();
        assert_eq!(active["properties"], json!({}));
        assert_eq!(active["additionalProperties"], false);

        let names: Vec<&str> = TelemetryTool::all()
            .iter()
            .map(TelemetryTool::name)
            .collect();
        assert!(names.contains(&"telemetry_stats"));
        assert!(names.contains(&"list_telemetry_logs"));
        assert!(names.contains(&"list_tool_logs"));
        assert!(names.contains(&"get_active_requests"));
    }

    #[tokio::test]
    async fn list_telemetry_logs_returns_newest_first_with_clamping() {
        let (state, _dir) = test_state().await;
        insert_telemetry_log(&state, "old", 1_000).await;
        insert_telemetry_log(&state, "mid", 2_000).await;
        insert_telemetry_log(&state, "new", 3_000).await;

        let all = call(TelemetryTool::ListTelemetryLogs, &state, json!({})).await;
        assert_eq!(ids(&all), vec!["new", "mid", "old"]);
        // Same camelCase shape as GET /api/telemetry/logs.
        assert_eq!(all["logs"][0]["createdAt"], 3_000);
        assert_eq!(all["logs"][0]["statusCode"], 200);
        assert_eq!(all["logs"][0]["isStreaming"], 0);

        // limit 0 clamps to 1, oversize clamps to 100 (only 3 rows exist).
        let one = call(
            TelemetryTool::ListTelemetryLogs,
            &state,
            json!({ "limit": 0 }),
        )
        .await;
        assert_eq!(ids(&one), vec!["new"]);
        let capped = call(
            TelemetryTool::ListTelemetryLogs,
            &state,
            json!({ "limit": 500 }),
        )
        .await;
        assert_eq!(ids(&capped).len(), 3);

        // Negative offset clamps to 0; offset pages newest first.
        let negative = call(
            TelemetryTool::ListTelemetryLogs,
            &state,
            json!({ "offset": -5 }),
        )
        .await;
        assert_eq!(ids(&negative), vec!["new", "mid", "old"]);
        let page = call(
            TelemetryTool::ListTelemetryLogs,
            &state,
            json!({ "limit": 1, "offset": 1 }),
        )
        .await;
        assert_eq!(ids(&page), vec!["mid"]);
    }

    #[tokio::test]
    async fn list_tool_logs_filters_by_type_and_clamps() {
        let (state, _dir) = test_state().await;
        insert_tool_log(&state, "search_old", "search", 1_000).await;
        insert_tool_log(&state, "fetch_mid", "fetch", 2_000).await;
        insert_tool_log(&state, "search_new", "search", 3_000).await;
        insert_tool_log(&state, "other", "other", 4_000).await;

        let all = call(TelemetryTool::ListToolLogs, &state, json!({})).await;
        assert_eq!(
            ids(&all),
            vec!["other", "search_new", "fetch_mid", "search_old"]
        );

        let searches = call(
            TelemetryTool::ListToolLogs,
            &state,
            json!({ "type": "search" }),
        )
        .await;
        assert_eq!(ids(&searches), vec!["search_new", "search_old"]);
        assert!(searches["logs"]
            .as_array()
            .unwrap()
            .iter()
            .all(|log| log["toolType"] == "search"));

        let fetches = call(
            TelemetryTool::ListToolLogs,
            &state,
            json!({ "type": "fetch" }),
        )
        .await;
        assert_eq!(ids(&fetches), vec!["fetch_mid"]);

        // Unknown types behave like the route: no filter.
        let unknown = call(
            TelemetryTool::ListToolLogs,
            &state,
            json!({ "type": "bogus" }),
        )
        .await;
        assert_eq!(ids(&unknown).len(), 4);

        // limit 0 clamps to 1; negative offset clamps to 0.
        let one = call(TelemetryTool::ListToolLogs, &state, json!({ "limit": 0 })).await;
        assert_eq!(ids(&one), vec!["other"]);
        let page = call(
            TelemetryTool::ListToolLogs,
            &state,
            json!({ "limit": 500, "offset": -1 }),
        )
        .await;
        assert_eq!(ids(&page).len(), 4);
    }

    #[tokio::test]
    async fn get_active_requests_reports_empty_registry() {
        let (state, _dir) = test_state().await;
        let active = call(TelemetryTool::GetActiveRequests, &state, json!({})).await;
        assert_eq!(active, json!({ "count": 0, "activeUpstreamIds": [] }));
    }
}
