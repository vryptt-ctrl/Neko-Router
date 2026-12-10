//! Minimal JSON-RPC 2.0 shapes for the MCP server, ported from
//! `src/services/mcp/types.ts`.

use serde_json::Value;

pub const PARSE_ERROR: i64 = -32700;
pub const INVALID_REQUEST: i64 = -32600;
pub const METHOD_NOT_FOUND: i64 = -32601;
pub const INVALID_PARAMS: i64 = -32602;
pub const INTERNAL_ERROR: i64 = -32603;

/// `isJsonRpcRequest`: an object with `jsonrpc: "2.0"`, a string `method` and
/// an optional string/number `id`.
pub fn is_json_rpc_request(value: &Value) -> bool {
    let Some(message) = value.as_object() else {
        return false;
    };
    message.get("jsonrpc").and_then(Value::as_str) == Some("2.0")
        && message.get("method").and_then(Value::as_str).is_some()
        && match message.get("id") {
            None => true,
            Some(id) => id.is_string() || id.is_number(),
        }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn accepts_valid_requests_and_notifications() {
        assert!(is_json_rpc_request(
            &json!({ "jsonrpc": "2.0", "id": 1, "method": "ping" })
        ));
        assert!(is_json_rpc_request(
            &json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })
        ));
        assert!(is_json_rpc_request(
            &json!({ "jsonrpc": "2.0", "id": "abc", "method": "tools/list" })
        ));
    }

    #[test]
    fn rejects_malformed_messages() {
        assert!(!is_json_rpc_request(&json!(null)));
        assert!(!is_json_rpc_request(&json!({ "id": 1, "method": "ping" })));
        assert!(!is_json_rpc_request(
            &json!({ "jsonrpc": "1.0", "id": 1, "method": "ping" })
        ));
        assert!(!is_json_rpc_request(
            &json!({ "jsonrpc": "2.0", "id": true, "method": "ping" })
        ));
        assert!(!is_json_rpc_request(
            &json!({ "jsonrpc": "2.0", "id": 1, "method": 5 })
        ));
    }
}
