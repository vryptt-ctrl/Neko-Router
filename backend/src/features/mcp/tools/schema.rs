//! Shared JSON Schema helpers and argument parsing for MCP tools.

use serde_json::{json, Map, Value};

pub fn object_schema(properties: Value, required: &[&str]) -> Value {
    json!({
        "type": "object",
        "properties": properties,
        "required": required,
        "additionalProperties": false,
    })
}

pub fn pretty(value: &Value) -> String {
    serde_json::to_string_pretty(value).unwrap_or_default()
}

pub fn as_string<'a>(args: &'a Map<String, Value>, name: &str) -> Option<&'a str> {
    args.get(name).and_then(Value::as_str)
}

pub fn as_i64(args: &Map<String, Value>, name: &str) -> Option<i64> {
    args.get(name)
        .and_then(Value::as_f64)
        .filter(|value| value.is_finite())
        .map(|value| value as i64)
}

pub fn as_bool(args: &Map<String, Value>, name: &str) -> Option<bool> {
    args.get(name).and_then(Value::as_bool)
}

pub fn as_string_array(args: &Map<String, Value>, name: &str) -> Option<Vec<String>> {
    args.get(name).and_then(Value::as_array).map(|values| {
        values
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_string)
            .collect()
    })
}

/// Same defaults and bounds as `/api/telemetry/logs`.
pub fn clamp_limit(value: Option<i64>) -> i64 {
    value.unwrap_or(50).clamp(1, 100)
}

pub fn clamp_offset(value: Option<i64>) -> i64 {
    value.unwrap_or(0).max(0)
}

/// Minimal validator for the subset of JSON Schema used by the tool registry:
/// required fields, declared types, enums, numeric bounds, string length and
/// array items. Kept dependency-free so musl builds stay small.
pub fn validate_args(schema: &Value, args: &Map<String, Value>) -> Result<(), String> {
    if let Some(required) = schema.get("required").and_then(Value::as_array) {
        for name in required.iter().filter_map(Value::as_str) {
            if !args.contains_key(name) {
                return Err(format!("missing required argument: {name}"));
            }
        }
    }

    let properties = schema.get("properties").and_then(Value::as_object);
    if schema.get("additionalProperties") == Some(&Value::Bool(false)) {
        if let Some(properties) = properties {
            for key in args.keys() {
                if !properties.contains_key(key) {
                    return Err(format!("unknown argument: {key}"));
                }
            }
        }
    }

    if let Some(properties) = properties {
        for (key, value) in args {
            if let Some(property) = properties.get(key) {
                validate_value(key, value, property)?;
            }
        }
    }
    Ok(())
}

fn validate_value(name: &str, value: &Value, schema: &Value) -> Result<(), String> {
    if value.is_null() {
        return Ok(());
    }

    if let Some(expected) = schema.get("type").and_then(Value::as_str) {
        let matches = match expected {
            "string" => value.is_string(),
            "integer" => value
                .as_f64()
                .map(|number| number.fract() == 0.0)
                .unwrap_or(false),
            "number" => value.is_number(),
            "boolean" => value.is_boolean(),
            "array" => value.is_array(),
            "object" => value.is_object(),
            _ => true,
        };
        if !matches {
            return Err(format!("argument {name} must be {expected}"));
        }
    }

    if let Some(values) = schema.get("enum").and_then(Value::as_array) {
        if !values.contains(value) {
            let allowed: Vec<&str> = values.iter().filter_map(Value::as_str).collect();
            return Err(format!(
                "argument {name} must be one of: {}",
                allowed.join(", ")
            ));
        }
    }

    if let Some(number) = value.as_f64() {
        if let Some(minimum) = schema.get("minimum").and_then(Value::as_f64) {
            if number < minimum {
                return Err(format!("argument {name} must be >= {minimum}"));
            }
        }
        if let Some(maximum) = schema.get("maximum").and_then(Value::as_f64) {
            if number > maximum {
                return Err(format!("argument {name} must be <= {maximum}"));
            }
        }
    }

    if let (Some(min_length), Some(text)) = (
        schema.get("minLength").and_then(Value::as_u64),
        value.as_str(),
    ) {
        if (text.chars().count() as u64) < min_length {
            return Err(format!(
                "argument {name} must be at least {min_length} characters"
            ));
        }
    }

    if let (Some(items), Some(array)) = (schema.get("items"), value.as_array()) {
        for item in array {
            validate_value(name, item, items)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_missing_unknown_and_mistyped_arguments() {
        let schema = object_schema(
            json!({
                "query": { "type": "string", "minLength": 1 },
                "limit": { "type": "integer", "minimum": 1, "maximum": 10 },
                "mode": { "type": "string", "enum": ["a", "b"] },
                "tags": { "type": "array", "items": { "type": "string" } },
            }),
            &["query"],
        );

        assert!(validate_args(
            &schema,
            &json!({ "query": "x" }).as_object().unwrap().clone()
        )
        .is_ok());
        assert!(validate_args(&schema, &json!({}).as_object().unwrap().clone()).is_err());
        assert!(validate_args(
            &schema,
            &json!({ "query": "x", "nope": 1 })
                .as_object()
                .unwrap()
                .clone()
        )
        .is_err());
        assert!(validate_args(
            &schema,
            &json!({ "query": "x", "limit": 0 })
                .as_object()
                .unwrap()
                .clone()
        )
        .is_err());
        assert!(validate_args(
            &schema,
            &json!({ "query": "x", "mode": "c" })
                .as_object()
                .unwrap()
                .clone()
        )
        .is_err());
        assert!(validate_args(
            &schema,
            &json!({ "query": "x", "tags": ["a", 1] })
                .as_object()
                .unwrap()
                .clone()
        )
        .is_err());
    }

    #[test]
    fn clamps_pagination() {
        assert_eq!(clamp_limit(None), 50);
        assert_eq!(clamp_limit(Some(0)), 1);
        assert_eq!(clamp_limit(Some(500)), 100);
        assert_eq!(clamp_offset(None), 0);
        assert_eq!(clamp_offset(Some(-3)), 0);
        assert_eq!(clamp_offset(Some(7)), 7);
    }
}
