//! Anthropic <-> OpenAI compatibility bridge, ported from
//! `src/services/compat/*`.

pub mod model_resolve;
pub mod request;
pub mod response;
pub mod shared;
pub mod stream;

use serde_json::{Map, Value};

/// Port of `estimateInputTokens`: compact JSON of system/messages/tools, then
/// `ceil(length / 4)` using JavaScript string length (UTF-16 code units).
pub fn estimate_input_tokens(body: &Value) -> i64 {
    let mut object = Map::new();
    for key in ["system", "messages", "tools"] {
        if let Some(value) = body.get(key) {
            object.insert(key.to_string(), value.clone());
        }
    }

    let serialized = serde_json::to_string(&Value::Object(object)).unwrap_or_default();
    let utf16_len = serialized.encode_utf16().count() as f64;
    ((utf16_len / 4.0).ceil() as i64).max(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn estimates_from_serialized_fields_only() {
        let body = json!({
            "system": "be nice",
            "messages": [{ "role": "user", "content": "hello" }],
            "model": "ignored",
        });
        let expected_json = serde_json::to_string(&json!({
            "system": "be nice",
            "messages": [{ "role": "user", "content": "hello" }],
        }))
        .unwrap();
        assert_eq!(
            estimate_input_tokens(&body),
            (expected_json.len() as f64 / 4.0).ceil() as i64
        );
    }

    #[test]
    fn empty_body_serializes_to_an_empty_object() {
        // JSON.stringify({}) is "{}" (2 chars) -> ceil(2/4) = 1, same as TS.
        assert_eq!(estimate_input_tokens(&json!({})), 1);
    }
}
