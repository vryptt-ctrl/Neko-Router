//! Native OpenAI-compatible chat completions proxy.
//!
//! This is the first slice of the phase 3 proxy: provider selection,
//! permission/quota/rate-limit checks, failover across providers and key pools,
//! streaming passthrough with telemetry, and the exact response cache is not
//! ported yet. Provider-specific request transforms (Copilot, Antigravity,
//! Codex) are also still pending; those upstreams use the generic path for now.

use std::time::{Duration, Instant};

use actix_web::http::header::HeaderMap;
use actix_web::http::StatusCode;
use actix_web::{HttpResponse, ResponseError};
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

fn error_response(
    status: StatusCode,
    message: &str,
    error_type: &str,
    code: Option<&str>,
) -> HttpResponse {
    let mut error = json!({ "message": message, "type": error_type });
    if let Some(code) = code {
        error["code"] = json!(code);
    }
    HttpResponse::build(status).json(json!({ "error": error }))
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
        provider: "openai".to_string(),
        endpoint: "/v1/chat/completions".to_string(),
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

pub async fn proxy_openai_chat_completions(
    state: &AppState,
    req_headers: &HeaderMap,
    body: Value,
    client_key: Option<&ClientKey>,
) -> Result<HttpResponse, AppError> {
    proxy_openai_chat_completions_inner(state, req_headers, body, client_key, true).await
}

/// Cross-format fallback: when no OpenAI provider can serve the request, try
/// an Anthropic upstream by translating the request/response bridge.
async fn openai_via_anthropic(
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

    let all_active = routing::get_active_upstream_keys(&state.db.read, "anthropic").await?;
    let direct = routing::select_upstream_candidates(
        &state.router,
        &all_active,
        "anthropic",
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
            "anthropic",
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
    let mut anthropic_body =
        crate::features::compat::request::openai_to_anthropic_request(&Value::Object(merged));
    anthropic_body["model"] = json!(target_model);
    let wants_stream = anthropic_body.get("stream").map(js_truthy).unwrap_or(false);

    let response = Box::pin(
        crate::features::proxy::service::anthropic::proxy_anthropic_messages_inner(
            state,
            req_headers,
            anthropic_body,
            client_key,
            false,
        ),
    )
    .await?;

    Ok(Some(
        crate::features::proxy::service::adapters::adapt_anthropic_response_to_openai(
            response,
            &target_model,
            wants_stream,
        )
        .await,
    ))
}

pub(crate) async fn proxy_openai_chat_completions_inner(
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

    let all_active = routing::get_active_upstream_keys(&state.db.read, "openai").await?;
    let selection = routing::select_upstream_candidates(
        &state.router,
        &all_active,
        "openai",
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
                openai_via_anthropic(state, req_headers, &body, client_key).await?
            {
                return Ok(bridged);
            }
        }

        if !self_loop_upstreams.is_empty() {
            return Ok(error_response(
                StatusCode::BAD_REQUEST,
                "Upstream provider points back to Neko-Router's own endpoint (routing loop detected). Change its Base URL to a real upstream provider.",
                "router_error",
                Some("upstream_self_loop"),
            ));
        }

        let (status, error_type, code, message) = match selection.error {
            Some(routing::SelectionError::NoAllowedProviders) => (
                StatusCode::FORBIDDEN,
                "permission_error",
                Some("provider_access_denied"),
                selection.message.clone().unwrap_or_default(),
            ),
            Some(routing::SelectionError::ModelNotEnabled) => (
                StatusCode::BAD_REQUEST,
                "invalid_request_error",
                Some("model_not_enabled"),
                selection.message.clone().unwrap_or_else(|| {
                    format!(
                        "Model '{requested_model}' is not enabled on any active OpenAI upstream provider. Enable it in Upstream Settings."
                    )
                }),
            ),
            _ => (
                StatusCode::SERVICE_UNAVAILABLE,
                "router_error",
                Some("no_upstream_key"),
                selection.message.clone().unwrap_or_else(|| {
                    "No active OpenAI upstream provider configured in Neko-Router".to_string()
                }),
            ),
        };

        return Ok(error_response(status, &message, error_type, code));
    }

    if let Some(client_key) = client_key {
        if let Some(error) = client_auth::token_quota_error(client_key) {
            return Ok(error.error_response());
        }
        if client_key.rate_limit.filter(|limit| *limit > 0).is_some()
            && !client_auth::check_client_rate_limit(state, &client_key.id, client_key.rate_limit)
        {
            return Ok(
                client_auth::rate_limit_error(client_key.rate_limit.unwrap()).error_response(),
            );
        }
    }

    let settings = optimizer::get_settings(&state.db.read).await;
    let mut optimized = optimizer::optimize_request_body(&body, "openai", &settings);
    optimized = optimizer::normalize_developer_role(optimized);

    let is_stream = optimized.get("stream").map(js_truthy).unwrap_or(false);
    if is_stream {
        let mut options = match optimized.get("stream_options").cloned() {
            Some(Value::Object(object)) => Value::Object(object),
            _ => json!({}),
        };
        options["include_usage"] = json!(true);
        optimized["stream_options"] = options;
    }

    let model = optimized
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();
    let timeout_seconds = settings.request_timeout_seconds;

    let active =
        state
            .active_requests
            .register_owned(crate::features::telemetry::service::ActiveRequest {
                id: format!("req_{}", uuid::Uuid::new_v4().simple()),
                client_key_id: client_key.map(|key| key.id.clone()),
                upstream_key_id: Some(upstream_candidates[0].id.clone()),
                provider: "openai".to_string(),
                model: model.clone(),
                started_at: crate::platform::util::now_ms(),
                last_activity_at: crate::platform::util::now_ms(),
            });

    // Exact response cache.
    let mut cache_key: Option<String> = None;
    if settings.cache_enabled {
        let messages = optimized.get("messages").cloned().unwrap_or(Value::Null);
        let scope = format!(
            "{}:{}",
            client_key.map(|key| key.id.as_str()).unwrap_or("anon"),
            upstream_candidates[0].id
        );
        let key = cache::compute_cache_key("openai", &model, &messages, &scope);
        if let Ok(Some(cached)) = cache::get_cached(&state.db.read, &key).await {
            return Ok(cache::serve_openai(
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

    let mut last_error_response: Option<reqwest::Response> = None;
    let mut last_attempt_error: Option<String> = None;
    let mut last_attempt_timeout = false;
    let mut resolved: Option<reqwest::Response> = None;
    let mut last_upstream: UpstreamKey = upstream_candidates[0].clone();
    let mut chosen_upstream: Option<UpstreamKey> = None;
    let mut chosen_is_codex = false;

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
            let upstream_model =
                routing::resolve_upstream_model_id(candidate, Some(&requested_model));
            let mut payload = optimized.clone();
            if let Value::Object(object) = &mut payload {
                object.insert("model".into(), json!(upstream_model.clone()));
            }

            let is_copilot = candidate
                .base_url
                .as_deref()
                .map(|base| base.contains("githubcopilot.com"))
                .unwrap_or(false)
                || key.starts_with("ghu_")
                || key.starts_with("gho_");
            let is_antigravity = candidate
                .base_url
                .as_deref()
                .map(|base| {
                    base.contains("cloudcode-pa.googleapis.com")
                        || base.contains("daily-cloudcode-pa.googleapis.com")
                })
                .unwrap_or(false)
                || key.starts_with("ya29.")
                || candidate.name.to_lowercase().contains("antigravity");
            let is_codex = candidate
                .base_url
                .as_deref()
                .map(|base| base.contains("chatgpt.com/backend-api/codex"))
                .unwrap_or(false)
                || candidate.name.to_lowercase().contains("codex");

            let url = if is_codex {
                candidate
                    .base_url
                    .as_deref()
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .unwrap_or(crate::features::providers::codex::BASE_URL)
                    .to_string()
            } else {
                format!("{}/chat/completions", routing::get_base_url(candidate))
            };

            let mut request = state
                .http
                .post(&url)
                .header("Content-Type", "application/json");

            if is_copilot {
                let internal_token = match crate::features::providers::copilot::get_internal_token(
                    state, &key,
                )
                .await
                {
                    Ok(token) => token,
                    Err(error) => {
                        last_attempt_error = Some(error.message);
                        last_attempt_timeout = false;
                        continue;
                    }
                };
                payload = crate::features::providers::copilot::transform_request_body(
                    &payload,
                    &upstream_model,
                );
                for (name, value) in
                    crate::features::providers::copilot::headers(&internal_token, is_stream)
                {
                    request = request.header(name, value);
                }
            } else if is_antigravity {
                let mut entry = entries
                    .iter()
                    .find(|entry| entry.key == key)
                    .or_else(|| entries.iter().find(|entry| entry.is_active))
                    .cloned();
                let mut effective_key = key.clone();
                if let Some(antigravity_entry) = entry.as_mut() {
                    effective_key = crate::features::providers::antigravity::ensure_access_token(
                        state,
                        &candidate.id,
                        antigravity_entry,
                    )
                    .await;
                }
                for (name, value) in
                    crate::features::providers::antigravity::headers(&effective_key, is_stream)
                {
                    request = request.header(name, value);
                }
            } else if is_codex {
                let mut entry = entries
                    .iter()
                    .find(|entry| entry.key == key)
                    .or_else(|| entries.iter().find(|entry| entry.is_active))
                    .cloned();
                let mut effective_key = key.clone();
                if let Some(codex_entry) = entry.as_mut() {
                    effective_key = crate::features::providers::codex::ensure_access_token(
                        state,
                        &candidate.id,
                        codex_entry,
                    )
                    .await;
                }

                payload = crate::features::providers::codex::transform_chat_to_codex_responses(
                    &payload,
                    &upstream_model,
                );
                request = request
                    .header("Authorization", format!("Bearer {effective_key}"))
                    .header("originator", crate::features::providers::codex::ORIGINATOR)
                    .header("User-Agent", crate::features::providers::codex::USER_AGENT)
                    .header(
                        "Accept",
                        if is_stream {
                            "text/event-stream"
                        } else {
                            "application/json"
                        },
                    );
            } else {
                let auth_header = if candidate.follow_upstream != 0 {
                    match crate::features::proxy::service::passed_key(req_headers) {
                        Some(passed)
                            if !passed.starts_with("sk-neko-") && passed != "bb-default" =>
                        {
                            format!("Bearer {passed}")
                        }
                        _ => "Bearer bb-default".to_string(),
                    }
                } else {
                    format!("Bearer {key}")
                };
                request = request.header("Authorization", auth_header);
            }

            if timeout_seconds > 0 {
                request = request.timeout(Duration::from_secs(timeout_seconds as u64));
            }

            match request.json(&payload).send().await {
                Ok(response) if response.status().is_success() => {
                    resolved = Some(response);
                    chosen_upstream = Some(candidate.clone());
                    chosen_is_codex = is_codex;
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
        let (status, error_type, code, message) = if last_attempt_timeout {
            (
                StatusCode::GATEWAY_TIMEOUT,
                "timeout_error",
                Some("gateway_timeout"),
                format!(
                    "Gateway timeout: Request duration exceeded configured limit of {timeout_seconds}s."
                ),
            )
        } else {
            (
                StatusCode::BAD_GATEWAY,
                "gateway_error",
                None,
                last_attempt_error
                    .unwrap_or_else(|| "Failed to reach upstream provider".to_string()),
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

        // A gateway failure is retryable, so the cross-format bridge gets a turn.
        if allow_cross_fallback {
            if let Some(bridged) =
                openai_via_anthropic(state, req_headers, &body, client_key).await?
            {
                return Ok(bridged);
            }
        }

        return Ok(error_response(status, &message, error_type, code));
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
                openai_via_anthropic(state, req_headers, &body, client_key).await?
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
                // Mirrors `await upstreamResponse.json()` throwing: no
                // telemetry row and the raw body is surfaced.
                return Ok(HttpResponse::Ok()
                    .content_type("application/json")
                    .body(text));
            }
        };

        // Codex Responses payloads are reshaped into Chat Completions.
        let response_data = if chosen_is_codex {
            crate::features::providers::codex::convert_response_to_openai(&response_data, &model)
        } else {
            response_data
        };

        let usage = TokenUsage::from_json(response_data.get("usage").unwrap_or(&Value::Null));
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
                    "openai",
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
        format: if chosen_is_codex {
            StreamFormat::CodexOpenAi
        } else {
            StreamFormat::OpenAi
        },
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
