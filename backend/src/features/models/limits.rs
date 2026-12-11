//! Canonical context-limit resolution for catalog models.
//!
//! Upstream providers expose the context window under many different names
//! (and some expose nothing at all). This module is the single place that
//! decides which value wins and validates it. When the upstream reports no
//! usable value we fall back to the historical 1M default.

use serde_json::{Map, Value};

pub const MIN_CONTEXT_WINDOW: i64 = 1_024;
pub const MAX_CONTEXT_WINDOW: i64 = 10_000_000;

/// Historical fallback, kept for compatibility with the pre-rewrite catalog.
pub const DEFAULT_CONTEXT_WINDOW: i64 = 1_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ContextSource {
    /// Explicit metadata from the upstream model entry.
    Upstream,
    /// The upstream reported nothing usable; the default is used.
    Default,
}

impl ContextSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Upstream => "upstream",
            Self::Default => "default",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ContextLimit {
    pub context_window: i64,
    pub max_output_tokens: Option<i64>,
    pub source: ContextSource,
}

impl Default for ContextLimit {
    fn default() -> Self {
        Self {
            context_window: DEFAULT_CONTEXT_WINDOW,
            max_output_tokens: None,
            source: ContextSource::Default,
        }
    }
}

/// Context-window fields, most specific first. `max_tokens` is deliberately
/// absent: it is an output budget, not a context window.
const CONTEXT_PATHS: &[&[&str]] = &[
    &["context_window"],
    &["context_length"],
    &["contextWindow"],
    &["contextLength"],
    &["max_context_tokens"],
    &["limits", "context_window"],
    &["limits", "max_context_window_tokens"],
    &["capabilities", "limits", "max_context_window_tokens"],
    &["inputTokenLimit"],
    &["max_input_tokens"],
    &["details", "context_length"],
];

/// Output-budget fields, most specific first.
const OUTPUT_PATHS: &[&[&str]] = &[
    &["max_output_tokens"],
    &["outputTokenLimit"],
    &["limits", "max_output_tokens"],
    &["capabilities", "limits", "max_output_tokens"],
];

/// Resolves the context window and output budget for one catalog model.
pub fn resolve_context_limit(model: &Map<String, Value>) -> ContextLimit {
    let max_output_tokens = OUTPUT_PATHS
        .iter()
        .find_map(|path| lookup(model, path).and_then(parse_output_tokens));

    match CONTEXT_PATHS
        .iter()
        .find_map(|path| lookup(model, path).and_then(parse_context_window))
    {
        Some(context_window) => ContextLimit {
            context_window,
            max_output_tokens,
            source: ContextSource::Upstream,
        },
        None => ContextLimit {
            context_window: DEFAULT_CONTEXT_WINDOW,
            max_output_tokens,
            source: ContextSource::Default,
        },
    }
}

fn lookup<'a>(value: &'a Map<String, Value>, path: &[&str]) -> Option<&'a Value> {
    let (first, rest) = path.split_first()?;
    let mut current = value.get(*first)?;
    for segment in rest {
        current = current.as_object()?.get(*segment)?;
    }
    Some(current)
}

fn parse_number(value: &Value) -> Option<f64> {
    let number = match value {
        Value::Number(number) => number.as_f64()?,
        Value::String(text) => text.trim().parse::<f64>().ok()?,
        _ => return None,
    };
    if !number.is_finite() || number <= 0.0 {
        return None;
    }
    Some(number)
}

fn parse_context_window(value: &Value) -> Option<i64> {
    let tokens = parse_number(value)?.round() as i64;
    if tokens < MIN_CONTEXT_WINDOW {
        return None;
    }
    Some(tokens.min(MAX_CONTEXT_WINDOW))
}

fn parse_output_tokens(value: &Value) -> Option<i64> {
    let tokens = parse_number(value)?.round() as i64;
    if tokens <= 0 {
        return None;
    }
    Some(tokens.min(MAX_CONTEXT_WINDOW))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn resolve(value: Value) -> ContextLimit {
        resolve_context_limit(value.as_object().unwrap())
    }

    #[test]
    fn upstream_metadata_is_used() {
        let limit = resolve(json!({ "id": "gpt-4o", "context_length": 32_000 }));
        assert_eq!(limit.context_window, 32_000);
        assert_eq!(limit.source, ContextSource::Upstream);
    }

    #[test]
    fn accepts_numeric_strings_and_clamps_absurd_values() {
        let limit = resolve(json!({ "id": "mystery", "context_window": "200000" }));
        assert_eq!(limit.context_window, 200_000);
        assert_eq!(limit.source, ContextSource::Upstream);

        let limit = resolve(json!({ "id": "mystery", "context_window": 99_000_000 }));
        assert_eq!(limit.context_window, MAX_CONTEXT_WINDOW);

        for bad in [json!(0), json!(-5), json!("abc"), json!(null), json!(512)] {
            let limit = resolve(json!({ "id": "mystery", "context_window": bad }));
            assert_eq!(limit.context_window, DEFAULT_CONTEXT_WINDOW);
            assert_eq!(limit.source, ContextSource::Default);
        }
    }

    #[test]
    fn model_without_metadata_falls_back_to_one_million() {
        let limit = resolve(json!({ "id": "claude-sonnet-4" }));
        assert_eq!(limit.context_window, 1_000_000);
        assert_eq!(limit.source, ContextSource::Default);
    }

    #[test]
    fn reads_provider_specific_nested_paths() {
        let copilot = resolve(json!({
            "id": "some-model",
            "capabilities": { "limits": { "max_context_window_tokens": 64_000, "max_output_tokens": 4_096 } }
        }));
        assert_eq!(copilot.context_window, 64_000);
        assert_eq!(copilot.max_output_tokens, Some(4_096));
        assert_eq!(copilot.source, ContextSource::Upstream);

        let gemini = resolve(json!({ "id": "google/x", "inputTokenLimit": 1_048_576 }));
        assert_eq!(gemini.context_window, 1_048_576);
    }

    #[test]
    fn output_budget_never_becomes_the_context_window() {
        let limit = resolve(json!({ "id": "mystery", "max_output_tokens": 8_192 }));
        assert_eq!(limit.context_window, DEFAULT_CONTEXT_WINDOW);
        assert_eq!(limit.max_output_tokens, Some(8_192));
        assert_eq!(limit.source, ContextSource::Default);

        // `max_tokens` is an output budget and must be ignored entirely.
        let limit = resolve(json!({ "id": "mystery", "max_tokens": 16_384 }));
        assert_eq!(limit.context_window, DEFAULT_CONTEXT_WINDOW);
        assert_eq!(limit.max_output_tokens, None);
    }

    #[test]
    fn missing_id_falls_back_to_default() {
        let limit = resolve(json!({}));
        assert_eq!(limit, ContextLimit::default());
    }
}
