//! Canonical context-limit resolution for catalog models.
//!
//! Upstream providers expose the context window under many different names
//! (and some expose nothing at all), so this module is the single place that
//! decides which value wins, validates it, and records where it came from.
//! Everything else in the catalog reads the resolved fields.

use serde_json::{Map, Value};

use crate::db::models::ModelContextOverride;

pub const MIN_CONTEXT_WINDOW: i64 = 1_024;
pub const MAX_CONTEXT_WINDOW: i64 = 10_000_000;

/// Conservative fallback used when the settings row is absent.
pub const DEFAULT_CONTEXT_WINDOW: i64 = 128_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ContextSource {
    /// A row from `model_context_overrides`.
    Override,
    /// Explicit metadata from the upstream model entry.
    Upstream,
    /// Matched the static known-model table.
    Known,
    /// Nothing was available; the configured default is used.
    Default,
}

impl ContextSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Override => "override",
            Self::Upstream => "upstream",
            Self::Known => "known",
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

/// Returns the value unchanged when it is a plausible context window.
pub fn sanitize_context_window(tokens: i64) -> Option<i64> {
    if tokens < MIN_CONTEXT_WINDOW {
        return None;
    }
    Some(tokens.min(MAX_CONTEXT_WINDOW))
}

/// Output budgets only need to be positive; they may be much smaller than a
/// context window.
pub fn sanitize_output_tokens(tokens: i64) -> Option<i64> {
    if tokens <= 0 {
        return None;
    }
    Some(tokens.min(MAX_CONTEXT_WINDOW))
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

/// Well-known windows, matched case-insensitively by substring. More specific
/// ids come first. Values are conservative and only used when the upstream
/// entry carries no metadata; the source is reported as `known`.
const KNOWN_CONTEXT_WINDOWS: &[(&str, i64)] = &[
    ("o1-mini", 128_000),
    ("o3-mini", 200_000),
    ("o4-mini", 200_000),
    ("gpt-4o", 128_000),
    ("gpt-4.1", 1_000_000),
    ("gpt-4-turbo", 128_000),
    ("o1", 200_000),
    ("o3", 200_000),
    ("claude", 200_000),
    ("gemini", 1_000_000),
    ("deepseek", 64_000),
    ("qwen", 128_000),
    ("kimi", 256_000),
    ("moonshot", 256_000),
    ("glm", 128_000),
];

/// Resolves limits for one request, with the admin-configured default and the
/// current override rows baked in.
pub struct ContextResolver<'a> {
    default_context_window: i64,
    overrides: &'a [ModelContextOverride],
}

impl<'a> ContextResolver<'a> {
    pub fn new(default_context_window: i64, overrides: &'a [ModelContextOverride]) -> Self {
        Self {
            default_context_window: sanitize_context_window(default_context_window)
                .unwrap_or(DEFAULT_CONTEXT_WINDOW),
            overrides,
        }
    }

    pub fn resolve(&self, model: &Map<String, Value>) -> ContextLimit {
        let max_output_tokens = OUTPUT_PATHS
            .iter()
            .find_map(|path| lookup(model, path).and_then(parse_output_tokens));

        let id = model_id(model);
        if let Some(row) = self.matching_override(&id) {
            return ContextLimit {
                context_window: row.context_window,
                max_output_tokens: row.max_output_tokens.or(max_output_tokens),
                source: ContextSource::Override,
            };
        }

        if let Some(context_window) = CONTEXT_PATHS
            .iter()
            .find_map(|path| lookup(model, path).and_then(parse_context_window))
        {
            return ContextLimit {
                context_window,
                max_output_tokens,
                source: ContextSource::Upstream,
            };
        }

        if let Some(context_window) = known_context_window(&id) {
            return ContextLimit {
                context_window,
                max_output_tokens,
                source: ContextSource::Known,
            };
        }

        ContextLimit {
            context_window: self.default_context_window,
            max_output_tokens,
            source: ContextSource::Default,
        }
    }

    fn matching_override(&self, id: &str) -> Option<&ModelContextOverride> {
        self.overrides
            .iter()
            .filter(|row| pattern_matches(id, &row.pattern))
            .max_by_key(|row| row.pattern.len())
    }
}

/// Resolves with the built-in default and no overrides.
pub fn resolve_context_limit(model: &Map<String, Value>) -> ContextLimit {
    ContextResolver::new(DEFAULT_CONTEXT_WINDOW, &[]).resolve(model)
}

/// A pattern matches the exact id or a prefix followed by a separator, so
/// `gpt-4o` matches `gpt-4o-mini` but `gpt-4` does not match `gpt-4o`.
fn pattern_matches(id: &str, pattern: &str) -> bool {
    let id = id.to_lowercase();
    let pattern = pattern.to_lowercase();
    if pattern.is_empty() {
        return false;
    }
    if id == pattern {
        return true;
    }
    match id.strip_prefix(&pattern) {
        Some(rest) => rest
            .chars()
            .next()
            .map(|next| matches!(next, '-' | '/' | '.' | ':' | '_' | '@' | ' '))
            .unwrap_or(true),
        None => false,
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
    sanitize_context_window(parse_number(value)?.round() as i64)
}

fn parse_output_tokens(value: &Value) -> Option<i64> {
    sanitize_output_tokens(parse_number(value)?.round() as i64)
}

fn model_id(model: &Map<String, Value>) -> String {
    for field in ["id", "name", "root"] {
        if let Some(id) = model.get(field).and_then(Value::as_str) {
            let id = id.trim();
            if !id.is_empty() {
                return id.to_lowercase();
            }
        }
    }
    String::new()
}

fn known_context_window(model_id: &str) -> Option<i64> {
    KNOWN_CONTEXT_WINDOWS
        .iter()
        .find(|(needle, _)| model_id.contains(needle))
        .map(|(_, window)| *window)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn resolve(value: Value) -> ContextLimit {
        resolve_context_limit(value.as_object().unwrap())
    }

    fn row(
        pattern: &str,
        context_window: i64,
        max_output_tokens: Option<i64>,
    ) -> ModelContextOverride {
        ModelContextOverride {
            pattern: pattern.to_string(),
            context_window,
            max_output_tokens,
            updated_at: 0,
        }
    }

    #[test]
    fn upstream_metadata_wins_over_known_models() {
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
    fn known_models_are_used_without_metadata() {
        let limit = resolve(json!({ "id": "openai/gpt-4o-mini" }));
        assert_eq!(limit.context_window, 128_000);
        assert_eq!(limit.source, ContextSource::Known);

        let limit = resolve(json!({ "id": "claude-sonnet-4" }));
        assert_eq!(limit.context_window, 200_000);
        assert_eq!(limit.source, ContextSource::Known);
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

    #[test]
    fn overrides_win_over_upstream_metadata() {
        let overrides = vec![row("gpt-4o", 64_000, Some(8_192))];
        let resolver = ContextResolver::new(32_000, &overrides);
        let model = json!({ "id": "gpt-4o-mini", "context_length": 128_000 });
        let limit = resolver.resolve(model.as_object().unwrap());
        assert_eq!(limit.context_window, 64_000);
        assert_eq!(limit.max_output_tokens, Some(8_192));
        assert_eq!(limit.source, ContextSource::Override);
    }

    #[test]
    fn override_patterns_use_separator_boundaries_and_longest_prefix() {
        assert!(pattern_matches("gpt-4o-mini", "gpt-4o"));
        assert!(pattern_matches("openai/gpt-4o", "openai"));
        assert!(!pattern_matches("gpt-4o", "gpt-4"));
        assert!(pattern_matches("gpt-4-turbo", "gpt-4"));

        let overrides = vec![
            row("gpt-4o", 64_000, None),
            row("gpt-4o-mini", 16_000, None),
        ];
        let resolver = ContextResolver::new(DEFAULT_CONTEXT_WINDOW, &overrides);
        let model = json!({ "id": "gpt-4o-mini" });
        assert_eq!(
            resolver.resolve(model.as_object().unwrap()).context_window,
            16_000
        );
    }

    #[test]
    fn default_comes_from_the_resolver() {
        let resolver = ContextResolver::new(256_000, &[]);
        let model = json!({ "id": "mystery" });
        let limit = resolver.resolve(model.as_object().unwrap());
        assert_eq!(limit.context_window, 256_000);
        assert_eq!(limit.source, ContextSource::Default);

        // Invalid configured defaults fall back to the constant.
        let resolver = ContextResolver::new(0, &[]);
        let limit = resolver.resolve(model.as_object().unwrap());
        assert_eq!(limit.context_window, DEFAULT_CONTEXT_WINDOW);
    }
}
