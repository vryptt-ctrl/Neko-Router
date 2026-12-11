//! Port of `resolveCompatModel`.

use crate::features::providers::service::{model_enabled, parse_upstream_models};
use crate::platform::db::models::UpstreamKey;

pub fn resolve_compat_model(upstream: &UpstreamKey, requested_model: &str) -> String {
    let requested = requested_model.trim();

    if upstream.follow_upstream != 0 {
        return requested.to_string();
    }

    let models: Vec<serde_json::Value> = parse_upstream_models(upstream.models.as_deref())
        .into_iter()
        .filter(model_enabled)
        .collect();

    if models.is_empty() {
        return requested.to_string();
    }

    let target = requested.to_lowercase();
    let clean_target = if target.contains('/') {
        target.splitn(2, '/').nth(1).unwrap_or("").to_string()
    } else {
        target.clone()
    };

    let first_id = models[0]
        .get("id")
        .and_then(|value| value.as_str())
        .unwrap_or("")
        .to_string();

    if clean_target.is_empty() || clean_target == "unknown" {
        return first_id;
    }

    let found = models.iter().find_map(|model| {
        let id = model.get("id").and_then(|value| value.as_str())?;
        let id = id.to_lowercase();
        let clean_id = if id.contains('/') {
            id.splitn(2, '/').nth(1).unwrap_or("").to_string()
        } else {
            id.clone()
        };
        if id == target || id == clean_target || clean_id == clean_target {
            Some(id)
        } else {
            None
        }
    });

    found.unwrap_or(first_id)
}
