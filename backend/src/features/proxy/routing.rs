//! Upstream selection, ported from `src/services/router.ts`.
//!
//! Rotation counters live in `RouterState` (one per process, shared across
//! workers) exactly like the module-level maps in the Bun backend.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use actix_web::http::header::HeaderMap;
use parking_lot::Mutex;
use rand::seq::SliceRandom;
use sqlx::SqlitePool;

use crate::config::Config;
use crate::features::providers::repo as upstream_repo;
use crate::features::providers::service::{
    base_url, parse_allowed_providers, parse_upstream_key_entries, parse_upstream_models,
};
use crate::platform::db::models::{ClientKey, UpstreamKey};

#[derive(Default)]
pub struct RouterState {
    key_rotation: Mutex<HashMap<String, usize>>,
    provider_model_rotation: Mutex<HashMap<String, usize>>,
}

impl RouterState {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SelectionError {
    NoUpstreams,
    NoAllowedProviders,
    ModelNotEnabled,
}

#[derive(Debug, Clone, Default)]
pub struct UpstreamCandidatesResult {
    pub upstreams: Vec<UpstreamKey>,
    pub error: Option<SelectionError>,
    pub message: Option<String>,
}

fn strip_first_segment(value: &str) -> &str {
    match value.split_once('/') {
        Some((_, rest)) => rest,
        None => value,
    }
}

pub fn resolve_upstream_model_id(upstream: &UpstreamKey, requested_model: Option<&str>) -> String {
    let requested = requested_model.unwrap_or("").trim();
    if requested.is_empty() {
        return requested.to_string();
    }

    let models = parse_upstream_models(upstream.models.as_deref());
    if models.is_empty() {
        return requested.to_string();
    }

    let target = requested.to_lowercase();
    let mut candidates: HashSet<String> = HashSet::new();
    candidates.insert(target.clone());
    candidates.insert(strip_first_segment(&target).to_string());

    let mut configured_prefixes = Vec::new();
    if let Some(prefix) = &upstream.prefix {
        configured_prefixes.push(prefix.trim().to_lowercase());
    }
    configured_prefixes.push(upstream.provider.trim().to_lowercase());

    for prefix in configured_prefixes {
        if prefix.is_empty() {
            continue;
        }
        if let Some(remainder) = target.strip_prefix(&format!("{prefix}/")) {
            candidates.insert(remainder.to_string());
            candidates.insert(strip_first_segment(remainder).to_string());
        }
    }

    for model in models {
        let Some(id) = model.get("id").and_then(|value| value.as_str()) else {
            continue;
        };
        let id = id.trim().to_lowercase();
        if candidates.contains(&id) || candidates.contains(strip_first_segment(&id)) {
            return id;
        }
    }

    requested.to_string()
}

pub fn get_api_key_for_upstream(state: &RouterState, upstream: &UpstreamKey) -> String {
    let entries = parse_upstream_key_entries(upstream.api_keys.as_deref(), &upstream.api_key);
    if entries.is_empty() {
        return upstream.api_key.clone();
    }

    let active: Vec<&crate::features::providers::service::UpstreamKeyEntry> =
        entries.iter().filter(|entry| entry.is_active).collect();
    if active.is_empty() {
        return entries
            .first()
            .map(|entry| entry.key.clone())
            .unwrap_or_else(|| upstream.api_key.clone());
    }
    if active.len() == 1 || upstream.round_robin == 0 {
        return active[0].key.clone();
    }

    let mut rotations = state.key_rotation.lock();
    let index = rotations.entry(upstream.id.clone()).or_insert(0);
    let current = *index % active.len();
    *index = (current + 1) % active.len();
    active[current].key.clone()
}

pub fn get_active_upstream_key_entries(
    upstream: &UpstreamKey,
) -> Vec<crate::features::providers::service::UpstreamKeyEntry> {
    let entries = parse_upstream_key_entries(upstream.api_keys.as_deref(), &upstream.api_key);
    let active: Vec<_> = entries
        .iter()
        .filter(|entry| entry.is_active)
        .cloned()
        .collect();
    if active.is_empty() {
        entries
    } else {
        active
    }
}

pub async fn get_active_upstream_keys(
    pool: &SqlitePool,
    provider: &str,
) -> Result<Vec<UpstreamKey>, sqlx::Error> {
    let rows = upstream_repo::list_active_by_provider(pool, provider).await?;
    Ok(rows
        .into_iter()
        .filter(|upstream| {
            let entries =
                parse_upstream_key_entries(upstream.api_keys.as_deref(), &upstream.api_key);
            entries.is_empty() || entries.iter().any(|entry| entry.is_active)
        })
        .collect())
}

fn normalize_upstream_base_url(url: Option<&str>) -> String {
    url.unwrap_or("")
        .trim()
        .to_lowercase()
        .trim_end_matches('/')
        .to_string()
}

fn dedupe_same_endpoint_providers(keys: Vec<UpstreamKey>) -> Vec<UpstreamKey> {
    let mut custom_endpoints: HashSet<String> = HashSet::new();
    for key in &keys {
        if key.follow_upstream == 0 {
            let base = normalize_upstream_base_url(key.base_url.as_deref());
            if !base.is_empty() {
                custom_endpoints.insert(base);
            }
        }
    }

    keys.into_iter()
        .filter(|key| {
            if key.follow_upstream == 0 {
                return true;
            }
            let base = normalize_upstream_base_url(key.base_url.as_deref());
            !(base.is_empty() || !custom_endpoints.contains(&base))
        })
        .collect()
}

const SELF_URL_ENV_KEYS: [&str; 5] = [
    "ROUTER_PUBLIC_URL",
    "PUBLIC_URL",
    "PUBLIC_BASE_URL",
    "SELF_URL",
    "BASE_URL",
];

fn normalize_host_token(host: &str) -> String {
    let mut host = host.trim().to_lowercase();
    if host.starts_with('[') {
        host.remove(0);
    }
    if host.ends_with(']') {
        host.pop();
    }
    for suffix in [":80", ":443"] {
        if let Some(stripped) = host.strip_suffix(suffix) {
            host = stripped.to_string();
        }
    }
    host
}

fn authority_of(value: &str) -> Option<String> {
    if let Ok(uri) = value.parse::<actix_web::http::Uri>() {
        if let Some(authority) = uri.authority() {
            return Some(authority.as_str().to_string());
        }
    }
    if let Ok(uri) = format!("http://{value}").parse::<actix_web::http::Uri>() {
        if let Some(authority) = uri.authority() {
            return Some(authority.as_str().to_string());
        }
    }
    None
}

fn collect_self_hosts(headers: Option<&HeaderMap>, config: &Config) -> HashSet<String> {
    let mut hosts = HashSet::new();

    let mut add = |value: &str| {
        for part in value.split(',') {
            let normalized = normalize_host_token(part);
            if !normalized.is_empty() {
                hosts.insert(normalized);
            }
        }
    };

    if let Some(headers) = headers {
        if let Some(host) = headers.get("host").and_then(|value| value.to_str().ok()) {
            add(host);
        }
        if let Some(host) = headers
            .get("x-forwarded-host")
            .and_then(|value| value.to_str().ok())
        {
            add(host);
        }
    }

    for key in SELF_URL_ENV_KEYS {
        let Ok(value) = std::env::var(key) else {
            continue;
        };
        match authority_of(&value) {
            Some(authority) => add(&authority),
            None => add(&value),
        }
    }

    let port = config.port;
    for loopback in [
        format!("localhost:{port}"),
        format!("127.0.0.1:{port}"),
        format!("[::1]:{port}"),
    ] {
        add(&loopback);
    }

    hosts
}

pub fn is_self_referencing_upstream(
    base_url_value: Option<&str>,
    headers: Option<&HeaderMap>,
    config: &Config,
) -> bool {
    let Some(value) = base_url_value
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return false;
    };
    let Some(authority) = authority_of(value) else {
        return false;
    };
    let host = normalize_host_token(&authority);
    if host.is_empty() {
        return false;
    }
    collect_self_hosts(headers, config).contains(&host)
}

pub fn filter_self_referencing_upstreams(
    upstreams: Vec<UpstreamKey>,
    headers: Option<&HeaderMap>,
    config: &Config,
) -> (Vec<UpstreamKey>, Vec<UpstreamKey>) {
    let mut allowed = Vec::new();
    let mut blocked = Vec::new();
    for upstream in upstreams {
        if is_self_referencing_upstream(upstream.base_url.as_deref(), headers, config) {
            blocked.push(upstream);
        } else {
            allowed.push(upstream);
        }
    }
    (allowed, blocked)
}

#[allow(clippy::too_many_arguments)]
pub fn select_upstream_candidates(
    state: &RouterState,
    all_active: &[UpstreamKey],
    provider: &str,
    requested_model: Option<&str>,
    client_key: Option<&ClientKey>,
    max_providers: usize,
    preview: bool,
) -> UpstreamCandidatesResult {
    if all_active.is_empty() {
        return UpstreamCandidatesResult {
            upstreams: Vec::new(),
            error: Some(SelectionError::NoUpstreams),
            message: Some(format!(
                "No active {} upstream providers configured in Neko-Router.",
                provider.to_uppercase()
            )),
        };
    }

    let mut eligible: Vec<UpstreamKey> = all_active.to_vec();

    // 1. Permission check: client key allowed providers (default: all off).
    if let Some(client_key) = client_key {
        let allowed = parse_allowed_providers(Some(&client_key.allowed_providers));
        if allowed.is_empty() {
            return UpstreamCandidatesResult {
                upstreams: Vec::new(),
                error: Some(SelectionError::NoAllowedProviders),
                message: Some(format!(
                    "Client Key \"{}\" has no permitted upstream providers (Default: OFF all providers). Please enable providers for this key in the Neko-Router dashboard.",
                    client_key.name
                )),
            };
        }

        eligible.retain(|upstream| {
            allowed.contains(&upstream.id) || allowed.contains(&upstream.provider)
        });
        if eligible.is_empty() {
            return UpstreamCandidatesResult {
                upstreams: Vec::new(),
                error: Some(SelectionError::NoAllowedProviders),
                message: Some(format!(
                    "Client Key \"{}\" does not have permission to access any active {} providers.",
                    client_key.name,
                    provider.to_uppercase()
                )),
            };
        }
    }

    // 2. Filter by requested model (provider must have the same model enabled).
    let target = requested_model
        .map(|model| model.trim().to_lowercase())
        .unwrap_or_default();
    let clean_target = strip_first_segment(&target).to_string();
    let prefix_in_target = target.split_once('/').map(|(prefix, _)| prefix.to_string());

    let mut known_prefixes: HashSet<String> = HashSet::new();
    for key in all_active {
        if let Some(prefix) = &key.prefix {
            let prefix = prefix.trim().to_lowercase();
            if !prefix.is_empty() {
                known_prefixes.insert(prefix);
            }
        }
        known_prefixes.insert(key.provider.to_lowercase());
    }
    let is_router_prefix = prefix_in_target
        .as_ref()
        .map(|prefix| known_prefixes.contains(prefix))
        .unwrap_or(false);

    if !clean_target.is_empty() && clean_target != "unknown" {
        eligible.retain(|key| {
            if let Some(prefix) = &prefix_in_target {
                if is_router_prefix {
                    let key_prefix = key.prefix.as_deref().unwrap_or("").trim().to_lowercase();
                    if key_prefix != *prefix && key.provider.to_lowercase() != *prefix {
                        return false;
                    }
                }
            }

            // Pass-through bypasses the model check entirely.
            if key.follow_upstream != 0 {
                return true;
            }

            let models = parse_upstream_models(key.models.as_deref());
            if models.is_empty() {
                return true;
            }

            models.iter().any(|model| {
                let Some(id) = model.get("id").and_then(|value| value.as_str()) else {
                    return false;
                };
                let mid = id.to_lowercase();
                let m_clean = strip_first_segment(&mid);
                let matched = mid == target || mid == clean_target || m_clean == clean_target;
                matched && crate::features::providers::service::model_enabled(model)
            })
        });

        if eligible.is_empty() {
            return UpstreamCandidatesResult {
                upstreams: Vec::new(),
                error: Some(SelectionError::ModelNotEnabled),
                message: Some(format!(
                    "Model '{}' is not enabled on any permitted {} provider for this key.",
                    requested_model.unwrap_or(""),
                    provider.to_uppercase()
                )),
            };
        }
    }

    // 2b. Collapse providers that resolve to the same upstream endpoint.
    eligible = dedupe_same_endpoint_providers(eligible);

    let cap = max_providers.max(1);
    if eligible.len() == 1 {
        return UpstreamCandidatesResult {
            upstreams: vec![eligible[0].clone()],
            ..Default::default()
        };
    }

    // 3. Round-robin across providers that have the same model.
    let should_round_robin = client_key
        .map(|key| key.round_robin_providers != 0)
        .unwrap_or(true);

    let primary = if !should_round_robin {
        eligible
            .iter()
            .max_by_key(|upstream| upstream.weight)
            .cloned()
    } else {
        let rotation_key = format!(
            "{}:{}:{}",
            client_key.map(|key| key.id.as_str()).unwrap_or("global"),
            provider,
            if target.is_empty() {
                "any"
            } else {
                target.as_str()
            }
        );

        let mut rotations = state.provider_model_rotation.lock();
        let index = rotations.entry(rotation_key).or_insert(0);
        let current = index.wrapping_rem(eligible.len());
        if !preview {
            *index = (current + 1) % eligible.len();
        }
        eligible.get(current).cloned()
    };

    let primary = primary.unwrap_or_else(|| eligible[0].clone());

    let mut others: Vec<UpstreamKey> = eligible
        .iter()
        .filter(|upstream| upstream.id != primary.id)
        .cloned()
        .collect();
    others.shuffle(&mut rand::rng());

    let mut candidates = vec![primary];
    for upstream in others {
        if candidates.len() >= cap {
            break;
        }
        candidates.push(upstream);
    }

    UpstreamCandidatesResult {
        upstreams: candidates,
        ..Default::default()
    }
}

pub fn select_upstream_key(
    state: &RouterState,
    all_active: &[UpstreamKey],
    provider: &str,
    requested_model: Option<&str>,
    client_key: Option<&ClientKey>,
) -> UpstreamCandidatesResult {
    select_upstream_candidates(
        state,
        all_active,
        provider,
        requested_model,
        client_key,
        1,
        false,
    )
}

pub fn get_base_url(upstream: &UpstreamKey) -> String {
    base_url(upstream)
}
