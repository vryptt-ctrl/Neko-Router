//! MCP (Model Context Protocol) server over Streamable HTTP, stateless.
//! Implements the JSON-RPC surface: initialize, ping, tools/list, tools/call.
//! Ported from `src/services/mcp/server.ts`.

use serde_json::{json, Map, Value};

use super::tools::{find_mcp_tool, mcp_tools};
use super::types::{
    is_json_rpc_request, INTERNAL_ERROR, INVALID_PARAMS, INVALID_REQUEST, METHOD_NOT_FOUND,
};
use crate::state::AppState;

pub const MCP_PROTOCOL_VERSION: &str = "2025-06-18";
pub const MCP_SERVER_NAME: &str = "neko-router";
pub const MCP_SERVER_VERSION: &str = "1.0.0";

fn ok(id: Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn fail(id: Value, code: i64, message: &str, data: Option<Value>) -> Value {
    let mut error = Map::new();
    error.insert("code".into(), json!(code));
    error.insert("message".into(), json!(message));
    if let Some(data) = data {
        error.insert("data".into(), data);
    }
    json!({ "jsonrpc": "2.0", "id": id, "error": Value::Object(error) })
}

/// Handles one JSON-RPC message. Returns `None` for notifications.
pub async fn handle_mcp_message(state: &AppState, message: &Value) -> Option<Value> {
    if !is_json_rpc_request(message) {
        return Some(fail(Value::Null, INVALID_REQUEST, "Invalid Request", None));
    }

    let Some(id) = message.get("id").cloned() else {
        // Only notifications/initialized is defined; ignore anything else.
        return None;
    };
    let method = message
        .get("method")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let params = message.get("params");

    match method {
        "initialize" => Some(ok(
            id,
            json!({
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "capabilities": { "tools": {} },
                "serverInfo": { "name": MCP_SERVER_NAME, "version": MCP_SERVER_VERSION },
                "instructions": "Neko-Router gateway. Use tools to inspect models, keys, upstreams, aliases and telemetry, or to search the web.",
            }),
        )),

        "ping" => Some(ok(id, json!({}))),

        "tools/list" => {
            let tools: Vec<Value> = mcp_tools().iter().map(|tool| tool.descriptor()).collect();
            Some(ok(id, json!({ "tools": tools })))
        }

        "tools/call" => {
            let Some(name) = params
                .and_then(|params| params.get("name"))
                .and_then(Value::as_str)
            else {
                return Some(fail(
                    id,
                    INVALID_PARAMS,
                    "tools/call requires a tool name",
                    None,
                ));
            };
            let Some(tool) = find_mcp_tool(name) else {
                return Some(fail(
                    id,
                    INVALID_PARAMS,
                    &format!("Unknown tool: {name}"),
                    None,
                ));
            };

            let args: Map<String, Value> = params
                .and_then(|params| params.get("arguments"))
                .and_then(Value::as_object)
                .cloned()
                .unwrap_or_default();

            // Tool execution failures are reported in the result, not as
            // protocol errors.
            let result = tool.call(state, &args).await;
            let mut payload = Map::new();
            payload.insert(
                "content".into(),
                json!([{ "type": "text", "text": result.text }]),
            );
            if result.is_error {
                payload.insert("isError".into(), json!(true));
            }
            Some(ok(id, Value::Object(payload)))
        }

        other => Some(fail(
            id,
            METHOD_NOT_FOUND,
            &format!("Method not found: {other}"),
            None,
        )),
    }
}

/// Convenience wrapper used by the HTTP route and tests. Mirrors
/// `handleMcpPayload`, including the internal-error fallback.
pub async fn handle_mcp_payload(state: &AppState, payload: &Value) -> Option<Value> {
    handle_mcp_message(state, payload).await
}

/// Helper for the route: an unexpected failure becomes a JSON-RPC internal
/// error with a null id instead of a dropped connection.
pub fn internal_error(message: &str) -> Value {
    fail(Value::Null, INTERNAL_ERROR, message, None)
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
        let databases = Databases::connect(&config).await.unwrap();
        (
            AppState::new(config, databases, "test-secret".to_string()),
            dir,
        )
    }

    #[tokio::test]
    async fn initialize_and_ping_respond() {
        let (state, _dir) = test_state().await;

        let response = handle_mcp_message(
            &state,
            &json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize" }),
        )
        .await
        .unwrap();
        assert_eq!(response["id"], 1);
        assert_eq!(response["result"]["protocolVersion"], MCP_PROTOCOL_VERSION);
        assert_eq!(response["result"]["serverInfo"]["name"], "neko-router");

        let response = handle_mcp_message(
            &state,
            &json!({ "jsonrpc": "2.0", "id": "p", "method": "ping" }),
        )
        .await
        .unwrap();
        assert_eq!(response["result"], json!({}));
    }

    #[tokio::test]
    async fn notifications_get_no_response() {
        let (state, _dir) = test_state().await;
        let response = handle_mcp_message(
            &state,
            &json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
        )
        .await;
        assert!(response.is_none());
    }

    #[tokio::test]
    async fn tools_list_exposes_registry() {
        let (state, _dir) = test_state().await;
        let response = handle_mcp_message(
            &state,
            &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
        )
        .await
        .unwrap();
        let tools = response["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 11);
        assert!(tools.iter().any(|tool| tool["name"] == "search_web"));
    }

    #[tokio::test]
    async fn protocol_errors_use_json_rpc_codes() {
        let (state, _dir) = test_state().await;

        let response = handle_mcp_message(&state, &json!({ "id": 1 }))
            .await
            .unwrap();
        assert_eq!(response["error"]["code"], INVALID_REQUEST);
        assert_eq!(response["id"], Value::Null);

        let response = handle_mcp_message(
            &state,
            &json!({ "jsonrpc": "2.0", "id": 3, "method": "nope" }),
        )
        .await
        .unwrap();
        assert_eq!(response["error"]["code"], METHOD_NOT_FOUND);

        let response = handle_mcp_message(
            &state,
            &json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/call" }),
        )
        .await
        .unwrap();
        assert_eq!(response["error"]["code"], INVALID_PARAMS);

        let response = handle_mcp_message(
            &state,
            &json!({ "jsonrpc": "2.0", "id": 5, "method": "tools/call", "params": { "name": "unknown" } }),
        )
        .await
        .unwrap();
        assert_eq!(response["error"]["code"], INVALID_PARAMS);
        assert_eq!(response["error"]["message"], "Unknown tool: unknown");
    }
}
