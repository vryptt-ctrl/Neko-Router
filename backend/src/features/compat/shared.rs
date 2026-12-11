//! Helpers shared by both translation directions.

use serde_json::{json, Value};

/// Port of `parseToolInput`: null/empty -> `{}`, objects (and arrays, which
/// JavaScript also considers objects) pass through, strings are parsed as
/// JSON, unparseable strings become `{ raw }`.
pub fn parse_tool_input(raw: &Value) -> Value {
    match raw {
        Value::Null => json!({}),
        Value::String(text) if text.is_empty() => json!({}),
        Value::Object(_) | Value::Array(_) => raw.clone(),
        Value::String(text) => match serde_json::from_str::<Value>(text) {
            Ok(parsed @ (Value::Object(_) | Value::Array(_))) => parsed,
            _ => json!({ "raw": text }),
        },
        _ => json!({}),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_strings_objects_and_fallbacks() {
        assert_eq!(parse_tool_input(&json!("{\"a\":1}")), json!({ "a": 1 }));
        assert_eq!(parse_tool_input(&json!({ "a": 1 })), json!({ "a": 1 }));
        assert_eq!(parse_tool_input(&Value::Null), json!({}));
        assert_eq!(parse_tool_input(&json!("")), json!({}));
        assert_eq!(
            parse_tool_input(&json!("not json")),
            json!({ "raw": "not json" })
        );
        assert_eq!(parse_tool_input(&json!(42)), json!({}));
    }
}
