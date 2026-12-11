//! Native Anthropic Messages proxy, ported from
//! `src/services/proxy/anthropic.ts`.
//!
//! Same failover/telemetry structure as the OpenAI path. The exact response
//! cache and the cross-format bridge are not ported yet.

use std::time::{Duration, Instant};

use actix_web::http::header::HeaderMap;
use actix_web::http::StatusCode;
use actix_web::HttpResponse;
use serde_json::{json, Value};

use crate::error::AppError;
use crate::features::admin::optimizer;
use crate::features::models::aliases as model_aliases;
use crate::features::providers::service::js_truthy;
use crate::features::providers::service::truncate_chars;
use crate::features::proxy::failover;
use crate::features::proxy::routing;
use crate::features::proxy::service::cache::{self, CachedContext};
use crate::features::proxy::service::stream::{stream_body, StreamFormat, StreamMeta};
use crate::features::proxy::service::TokenUsage;
use crate::features::telemetry::service::{self as telemetry, TelemetryEvent};
use crate::platform::db::models::{ClientKey, UpstreamKey};
use crate::platform::security::client_auth;
use crate::state::AppState;

fn error_response(status: StatusCode, error_type: &str, message: &str) -> HttpResponse {
    HttpResponse::build(status).json(json!({
        "type": "error",
        "error": {
            "type": error_type,
            "message": message,
        }
    }))
}

fn telemetry_event(
    client_key: Option<&ClientKey>,
    upstream_key_id: &str,
    model: &str,
    usage: TokenUsage,
    status_code: u16,
    duration_ms: i64,
    is_streaming: bool,
    error_message: Option<String>,
) -> TelemetryEvent {
    TelemetryEvent {
        client_key_id: client_key.map(|key| key.id.clone()),
        client_key_name: client_key.map(|key| key.name.clone()),
        upstream_key_id: Some(upstream_key_id.to_string()),
        provider: "anthropic".to_string(),
        endpoint: "/v1/messages".to_string(),
        model: model.to_string(),
        prompt_tokens: usage.prompt,
        completion_tokens: usage.completion,
        cached_tokens: usage.cached,
        total_tokens: usage.total,
        status_code: status_code as i64,
        duration_ms,
        is_streaming,
        error_message,
    }
}

fn elapsed_ms(started: Instant) -> i64 {
    started.elapsed().as_millis() as i64
}

pub async fn proxy_anthropic_messages(
    state: &AppState,
    req_headers: &HeaderMap,
    body: Value,
    client_key: Option<&ClientKey>,
) -> Result<HttpResponse, AppError> {
    proxy_anthropic_messages_inner(state, req_headers, body, client_key, true).await
}

/// Cross-format fallback: when no Anthropic provider can serve the request,
/// try an OpenAI upstream through the translation bridge.
async fn anthropic_via_openai(
    state: &AppState,
    req_headers: &HeaderMap,
    body: &Value,
    client_key: Option<&ClientKey>,
) -> Result<Option<HttpResponse>, AppError> {
    let requested_model = body
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();

    let all_active = routing::get_active_upstream_keys(&state.db.read, "openai").await?;
    let direct = routing::select_upstream_candidates(
        &state.router,
        &all_active,
        "openai",
        Some(&requested_model),
        client_key,
        failover::FAILOVER_MAX_PROVIDERS,
        true,
    );
    let (mut candidates, _) = routing::filter_self_referencing_upstreams(
        direct.upstreams,
        Some(req_headers),
        &state.config,
    );
    let mut target_model = requested_model.clone();

    if candidates.is_empty() {
        let relaxed = routing::select_upstream_candidates(
            &state.router,
            &all_active,
            "openai",
            None,
            client_key,
            failover::FAILOVER_MAX_PROVIDERS,
            true,
        );
        let (relaxed, _) = routing::filter_self_referencing_upstreams(
            relaxed.upstreams,
            Some(req_headers),
            &state.config,
        );
        if relaxed.is_empty() {
            return Ok(None);
        }
        candidates = relaxed;
        let resolved = crate::features::compat::model_resolve::resolve_compat_model(
            &candidates[0],
            &requested_model,
        );
        target_model = if resolved.is_empty() {
            requested_model
        } else {
            resolved
        };
    }

    let mut merged = body.as_object().cloned().unwrap_or_default();
    merged.insert("model".to_string(), json!(target_model.clone()));
    let mut openai_body =
        crate::features::compat::request::anthropic_to_openai(&Value::Object(merged));
    openai_body["model"] = json!(target_model);

    let estimated_input_tokens = crate::features::compat::estimate_input_tokens(body);
    let wants_stream = openai_body.get("stream").map(js_truthy).unwrap_or(false);

    let response = Box::pin(
        crate::features::proxy::service::openai::proxy_openai_chat_completions_inner(
            state,
            req_headers,
            openai_body,
            client_key,
            false,
        ),
    )
    .await?;

    Ok(Some(
        crate::features::proxy::service::adapters::adapt_openai_response_to_anthropic(
            response,
            &target_model,
            estimated_input_tokens,
            wants_stream,
        )
        .await,
    ))
}

pub(crate) async fn proxy_anthropic_messages_inner(
    state: &AppState,
    req_headers: &HeaderMap,
    body: Value,
    client_key: Option<&ClientKey>,
    allow_cross_fallback: bool,
) -> Result<HttpResponse, AppError> {
    let started = Instant::now();
    let mut body = body;

    if body.get("model").map(Value::is_string).unwrap_or(false) {
        let model = body
            .get("model")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let resolved = model_aliases::resolve_model_alias(&state.db.read, &model).await?;
        body["model"] = json!(resolved);
    }
    let requested_model = body
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();

    let all_active = routing::get_active_upstream_keys(&state.db.read, "anthropic").await?;
    let selection = routing::select_upstream_candidates(
        &state.router,
        &all_active,
        "anthropic",
        Some(&requested_model),
        client_key,
        failover::FAILOVER_MAX_PROVIDERS,
        false,
    );

    let (upstream_candidates, self_loop_upstreams) = routing::filter_self_referencing_upstreams(
        selection.upstreams,
        Some(req_headers),
        &state.config,
    );

    if upstream_candidates.is_empty() {
        if allow_cross_fallback {
            if let Some(bridged) =
                anthropic_via_openai(state, req_headers, &body, client_key).await?
            {
                return Ok(bridged);
            }
        }

        if !self_loop_upstreams.is_empty() {
            return Ok(error_response(
                StatusCode::BAD_REQUEST,
                "router_error",
                "Upstream provider points back to Neko-Router's own endpoint (routing loop detected). Change its Base URL to a real upstream provider.",
            ));
        }

        let (status, error_type, message) = match selection.error {
            Some(routing::SelectionError::NoAllowedProviders) => (
                StatusCode::FORBIDDEN,
                "permission_error",
                selection.message.clone().unwrap_or_default(),
            ),
            Some(routing::SelectionError::ModelNotEnabled) => (
                StatusCode::BAD_REQUEST,
                "invalid_request_error",
                selection.message.clone().unwrap_or_else(|| {
                    format!(
                        "Model '{requested_model}' is not enabled on any active Anthropic upstream provider. Enable it in Upstream Settings."
                    )
                }),
            ),
            _ => (
                StatusCode::SERVICE_UNAVAILABLE,
                "router_error",
                selection.message.clone().unwrap_or_else(|| {
                    "No active Anthropic upstream key configured in Neko-Router".to_string()
                }),
            ),
        };

        return Ok(error_response(status, error_type, &message));
    }

    if let Some(client_key) = client_key {
        if let Some(limit) = client_key.token_limit.filter(|limit| *limit > 0) {
            if client_key.used_tokens >= limit {
                return Ok(error_response(
                    StatusCode::TOO_MANY_REQUESTS,
                    "insufficient_quota",
                    &format!(
                        "Token quota exceeded. Your key has consumed {} of {} allocated tokens.",
                        client_auth::thousands(client_key.used_tokens),
                        client_auth::thousands(limit)
                    ),
                ));
            }
        }
        if client_key.rate_limit.filter(|limit| *limit > 0).is_some()
            && !client_auth::check_client_rate_limit(state, &client_key.id, client_key.rate_limit)
        {
            return Ok(error_response(
                StatusCode::TOO_MANY_REQUESTS,
                "rate_limit_error",
                &format!(
                    "Rate limit exceeded. Key is restricted to {} requests per minute.",
                    client_key.rate_limit.unwrap()
                ),
            ));
        }
    }

    let settings = optimizer::get_settings(&state.db.read).await;
    let mut optimized = optimizer::optimize_request_body(&body, "anthropic", &settings);

    // Resolve against the primary provider once, exactly like the TS path.
    if optimized
        .get("model")
        .map(Value::is_string)
        .unwrap_or(false)
    {
        let upstream_model = routing::resolve_upstream_model_id(
            &upstream_candidates[0],
            optimized.get("model").and_then(Value::as_str),
        );
        optimized["model"] = json!(upstream_model);
    }

    let model = optimized
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();
    let is_stream = optimized.get("stream").map(js_truthy).unwrap_or(false);
    let timeout_seconds = settings.request_timeout_seconds;

    let active =
        state
            .active_requests
            .register_owned(crate::features::telemetry::service::ActiveRequest {
                id: format!("req_{}", uuid::Uuid::new_v4().simple()),
                client_key_id: client_key.map(|key| key.id.clone()),
                upstream_key_id: Some(upstream_candidates[0].id.clone()),
                provider: "anthropic".to_string(),
                model: model.clone(),
                started_at: crate::platform::util::now_ms(),
                last_activity_at: crate::platform::util::now_ms(),
            });

    // Exact response cache keyed on system/messages (undefined fields omitted,
    // like JSON.stringify of the TS object literal).
    let mut cache_key: Option<String> = None;
    if settings.cache_enabled {
        let mut messages = serde_json::Map::new();
        if let Some(system) = optimized.get("system") {
            messages.insert("system".to_string(), system.clone());
        }
        if let Some(value) = optimized.get("messages") {
            messages.insert("messages".to_string(), value.clone());
        }
        let scope = format!(
            "{}:{}",
            client_key.map(|key| key.id.as_str()).unwrap_or("anon"),
            upstream_candidates[0].id
        );
        let key = cache::compute_cache_key("anthropic", &model, &Value::Object(messages), &scope);
        if let Ok(Some(cached)) = cache::get_cached(&state.db.read, &key).await {
            return Ok(cache::serve_anthropic(
                &state.db,
                cached,
                CachedContext {
                    model: model.clone(),
                    upstream_key_id: upstream_candidates[0].id.clone(),
                    client_key: client_key.cloned(),
                    is_stream,
                    started,
                },
            ));
        }
        cache_key = Some(key);
    }

    let anthropic_version = req_headers
        .get("anthropic-version")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("2023-06-01")
        .to_string();
    let anthropic_beta = req_headers
        .get("anthropic-beta")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);

    let mut last_error_response: Option<reqwest::Response> = None;
    let mut last_attempt_error: Option<String> = None;
    let mut last_attempt_timeout = false;
    let mut resolved: Option<reqwest::Response> = None;
    let mut last_upstream: UpstreamKey = upstream_candidates[0].clone();
    let mut chosen_upstream: Option<UpstreamKey> = None;

    'provider: for candidate in &upstream_candidates {
        last_upstream = candidate.clone();
        active.set_upstream(Some(candidate.id.clone()));

        let primary_key = routing::get_api_key_for_upstream(&state.router, candidate);
        let entries = routing::get_active_upstream_key_entries(candidate);
        let key_candidates = failover::build_failover_key_candidates(
            &primary_key,
            &entries,
            failover::FAILOVER_MAX_ATTEMPTS,
        );

        for key in key_candidates {
            let url = format!("{}/v1/messages", routing::get_base_url(candidate));

            let mut request = state
                .http
                .post(&url)
                .header("Content-Type", "application/json")
                .header("x-api-key", key)
                .header("anthropic-version", anthropic_version.clone());
            if let Some(beta) = &anthropic_beta {
                request = request.header("anthropic-beta", beta);
            }

            if timeout_seconds > 0 {
                request = request.timeout(Duration::from_secs(timeout_seconds as u64));
            }

            match request.json(&optimized).send().await {
                Ok(response) if response.status().is_success() => {
                    resolved = Some(response);
                    chosen_upstream = Some(candidate.clone());
                    break 'provider;
                }
                Ok(response) => {
                    let status = response.status().as_u16();
                    last_error_response = Some(response);
                    last_attempt_error = None;
                    last_attempt_timeout = false;
                    if !failover::is_retryable_status(status) {
                        break 'provider;
                    }
                }
                Err(error) => {
                    last_attempt_timeout = error.is_timeout();
                    last_attempt_error = Some(error.to_string());
                }
            }
        }
    }

    let upstream = chosen_upstream.unwrap_or(last_upstream);

    let Some(upstream_response) = resolved.or(last_error_response) else {
        let (status, error_type, message) = if last_attempt_timeout {
            (
                StatusCode::GATEWAY_TIMEOUT,
                "timeout_error",
                format!(
                    "Gateway timeout: Request duration exceeded configured limit of {timeout_seconds}s."
                ),
            )
        } else {
            (
                StatusCode::BAD_GATEWAY,
                "gateway_error",
                last_attempt_error
                    .unwrap_or_else(|| "Failed to reach Anthropic upstream".to_string()),
            )
        };

        telemetry::record_telemetry(
            &state.db,
            telemetry_event(
                client_key,
                &upstream.id,
                &model,
                TokenUsage::default(),
                status.as_u16(),
                elapsed_ms(started),
                is_stream,
                Some(message.clone()),
            ),
        );

        if allow_cross_fallback {
            if let Some(bridged) =
                anthropic_via_openai(state, req_headers, &body, client_key).await?
            {
                return Ok(bridged);
            }
        }

        return Ok(error_response(status, error_type, &message));
    };

    let status = upstream_response.status().as_u16();
    if !upstream_response.status().is_success() {
        let content_type = upstream_response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("application/json")
            .to_string();
        let error_text = upstream_response.text().await.unwrap_or_default();

        telemetry::record_telemetry(
            &state.db,
            telemetry_event(
                client_key,
                &upstream.id,
                &model,
                TokenUsage::default(),
                status,
                elapsed_ms(started),
                is_stream,
                Some(truncate_chars(&error_text, 500)),
            ),
        );

        if allow_cross_fallback && failover::is_retryable_status(status) {
            if let Some(bridged) =
                anthropic_via_openai(state, req_headers, &body, client_key).await?
            {
                return Ok(bridged);
            }
        }

        return Ok(HttpResponse::build(
            StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY),
        )
        .content_type(content_type)
        .body(error_text));
    }

    if !is_stream {
        let text = upstream_response.text().await.unwrap_or_default();
        let response_data: Value = match serde_json::from_str(&text) {
            Ok(value) => value,
            Err(_) => {
                return Ok(HttpResponse::Ok()
                    .content_type("application/json")
                    .body(text))
            }
        };

        let usage = response_data.get("usage").unwrap_or(&Value::Null);
        let prompt = usage
            .get("input_tokens")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        let completion = usage
            .get("output_tokens")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        let cached = usage
            .get("cache_read_input_tokens")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        let usage = TokenUsage {
            prompt,
            completion,
            cached,
            total: prompt + completion,
        };

        telemetry::record_telemetry(
            &state.db,
            telemetry_event(
                client_key,
                &upstream.id,
                &model,
                usage,
                status,
                elapsed_ms(started),
                false,
                None,
            ),
        );
        if let Some(client_key) = client_key {
            telemetry::spawn_increment_client_key_tokens(
                &state.db,
                client_key.id.clone(),
                usage.total,
            );
        }

        if settings.cache_enabled {
            if let Some(key) = &cache_key {
                let _ = cache::set_cached(
                    &state.db.write,
                    key,
                    "anthropic",
                    &model,
                    &response_data,
                    usage.prompt,
                    usage.completion,
                    settings.cache_ttl_seconds,
                )
                .await;
            }
        }

        return Ok(HttpResponse::Ok()
            .content_type("application/json")
            .insert_header(("X-Cache-Status", "MISS"))
            .json(&response_data));
    }

    let content_type = upstream_response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("text/event-stream")
        .to_string();

    let meta = StreamMeta {
        format: StreamFormat::Anthropic,
        model: model.clone(),
        upstream_key_id: upstream.id.clone(),
        client_key: client_key.cloned(),
        status_code: status,
        started,
        active: Some(active),
    };
    let body_stream = stream_body(
        upstream_response.bytes_stream(),
        meta,
        state.db.write.clone(),
    );

    Ok(
        HttpResponse::build(StatusCode::from_u16(status).unwrap_or(StatusCode::OK))
            .content_type(content_type)
            .insert_header(("Cache-Control", "no-cache"))
            .insert_header(("Connection", "keep-alive"))
            .insert_header(("X-Accel-Buffering", "no"))
            .insert_header(("X-Cache-Status", "MISS"))
            .streaming(body_stream),
    )
}
