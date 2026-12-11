//! Exact response cache, ported from `getCachedResponse` /
//! `setCachedResponse` and `cached-responses.ts`.
//!
//! The cache key is SHA-256 of `provider:model:scope:JSON.stringify(messages)`.
//! `serde_json` runs with `preserve_order`, matching JavaScript object order.

use std::time::Instant;

use actix_web::HttpResponse;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::{Row, SqlitePool};

use crate::features::providers::service::js_truthy;
use crate::features::telemetry::service::{self as telemetry, TelemetryEvent};
use crate::platform::db::models::ClientKey;
use crate::platform::db::Databases;
use crate::platform::util::now_ms;

#[derive(Debug, Clone)]
pub struct CachedResponse {
    pub response_json: Value,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub total_tokens: i64,
}

pub fn compute_cache_key(provider: &str, model: &str, messages: &Value, scope: &str) -> String {
    let serialized = serde_json::to_string(messages).unwrap_or_default();
    let payload = format!("{provider}:{model}:{scope}:{serialized}");
    hex::encode(Sha256::digest(payload.as_bytes()))
}

pub async fn get_cached(
    pool: &SqlitePool,
    hash: &str,
) -> Result<Option<CachedResponse>, sqlx::Error> {
    let row = sqlx::query(
        "SELECT response_json, prompt_tokens, completion_tokens, total_tokens, expires_at
         FROM response_cache WHERE hash = ?",
    )
    .bind(hash)
    .fetch_optional(pool)
    .await?;

    let Some(row) = row else {
        return Ok(None);
    };

    let expires_at: i64 = row.try_get("expires_at")?;
    if expires_at < now_ms() {
        sqlx::query("DELETE FROM response_cache WHERE hash = ?")
            .bind(hash)
            .execute(pool)
            .await?;
        return Ok(None);
    }

    let response_json: String = row.try_get("response_json")?;
    Ok(Some(CachedResponse {
        response_json: serde_json::from_str(&response_json).unwrap_or(Value::Null),
        prompt_tokens: row.try_get("prompt_tokens")?,
        completion_tokens: row.try_get("completion_tokens")?,
        total_tokens: row.try_get("total_tokens")?,
    }))
}

#[allow(clippy::too_many_arguments)]
pub async fn set_cached(
    pool: &SqlitePool,
    hash: &str,
    provider: &str,
    model: &str,
    response: &Value,
    prompt_tokens: i64,
    completion_tokens: i64,
    ttl_seconds: i64,
) -> Result<(), sqlx::Error> {
    let now = now_ms();
    let expires_at = now + ttl_seconds * 1000;
    let response_json = serde_json::to_string(response).unwrap_or_default();

    sqlx::query(
        "INSERT INTO response_cache
         (hash, provider, model, response_json, prompt_tokens, completion_tokens, total_tokens,
          created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(hash) DO UPDATE SET
           response_json = excluded.response_json,
           expires_at = excluded.expires_at",
    )
    .bind(hash)
    .bind(provider)
    .bind(model)
    .bind(response_json)
    .bind(prompt_tokens)
    .bind(completion_tokens)
    .bind(prompt_tokens + completion_tokens)
    .bind(now)
    .bind(expires_at)
    .execute(pool)
    .await?;

    Ok(())
}

pub struct CachedContext {
    pub model: String,
    pub upstream_key_id: String,
    pub client_key: Option<ClientKey>,
    pub is_stream: bool,
    pub started: Instant,
}

fn record_cached_telemetry(
    databases: &Databases,
    provider: &str,
    endpoint: &str,
    cached: &CachedResponse,
    ctx: &CachedContext,
) {
    let duration_ms = (ctx.started.elapsed().as_millis() as i64).max(1);
    let event = TelemetryEvent {
        client_key_id: ctx.client_key.as_ref().map(|key| key.id.clone()),
        client_key_name: ctx.client_key.as_ref().map(|key| key.name.clone()),
        upstream_key_id: Some(ctx.upstream_key_id.clone()),
        provider: provider.to_string(),
        endpoint: endpoint.to_string(),
        model: ctx.model.clone(),
        prompt_tokens: cached.prompt_tokens,
        completion_tokens: cached.completion_tokens,
        // The full prompt was served from cache.
        cached_tokens: cached.prompt_tokens,
        total_tokens: cached.total_tokens,
        status_code: 200,
        duration_ms,
        is_streaming: ctx.is_stream,
        error_message: None,
    };
    telemetry::record_telemetry(databases, event);

    if let Some(client_key) = &ctx.client_key {
        telemetry::spawn_increment_client_key_tokens(
            databases,
            client_key.id.clone(),
            cached.completion_tokens,
        );
    }
}

pub fn serve_openai(
    databases: &Databases,
    cached: CachedResponse,
    ctx: CachedContext,
) -> HttpResponse {
    record_cached_telemetry(databases, "openai", "/v1/chat/completions", &cached, &ctx);

    if ctx.is_stream {
        let content = cached
            .response_json
            .pointer("/choices/0/message/content")
            .filter(|value| js_truthy(value))
            .cloned()
            .unwrap_or_else(|| json!(""));
        let created = now_ms() / 1000;

        let chunk = json!({
            "id": format!("chatcmpl-cache-{}", now_ms()),
            "object": "chat.completion.chunk",
            "created": created,
            "model": ctx.model,
            "choices": [{ "index": 0, "delta": { "content": content }, "finish_reason": "stop" }],
            "usage": {
                "prompt_tokens": cached.prompt_tokens,
                "completion_tokens": cached.completion_tokens,
                "total_tokens": cached.total_tokens,
                "prompt_tokens_details": { "cached_tokens": cached.prompt_tokens },
            }
        });

        return HttpResponse::Ok()
            .content_type("text/event-stream")
            .insert_header(("Cache-Control", "no-cache"))
            .insert_header(("Connection", "keep-alive"))
            .insert_header(("X-Cache-Status", "HIT"))
            .body(format!("data: {chunk}\n\ndata: [DONE]\n\n"));
    }

    HttpResponse::Ok()
        .content_type("application/json")
        .insert_header(("X-Cache-Status", "HIT"))
        .json(&cached.response_json)
}

pub fn serve_anthropic(
    databases: &Databases,
    cached: CachedResponse,
    ctx: CachedContext,
) -> HttpResponse {
    record_cached_telemetry(databases, "anthropic", "/v1/messages", &cached, &ctx);

    if ctx.is_stream {
        let text_content = cached
            .response_json
            .pointer("/content/0/text")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| {
                cached
                    .response_json
                    .get("content")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
            .unwrap_or_default();

        let message_id = format!("msg_cache_{}", now_ms());
        let chunks = [
            format!(
                "event: message_start\ndata: {}\n\n",
                json!({
                    "type": "message_start",
                    "message": {
                        "id": message_id,
                        "type": "message",
                        "role": "assistant",
                        "model": ctx.model,
                        "usage": {
                            "input_tokens": cached.prompt_tokens,
                            "output_tokens": cached.completion_tokens,
                            "cache_read_input_tokens": cached.prompt_tokens,
                        }
                    }
                })
            ),
            format!(
                "event: content_block_start\ndata: {}\n\n",
                json!({
                    "type": "content_block_start",
                    "index": 0,
                    "content_block": { "type": "text", "text": "" }
                })
            ),
            format!(
                "event: content_block_delta\ndata: {}\n\n",
                json!({
                    "type": "content_block_delta",
                    "index": 0,
                    "delta": { "type": "text_delta", "text": text_content }
                })
            ),
            "event: content_block_stop\ndata: {\"type\":\"content_block_stop\",\"index\":0}\n\n"
                .to_string(),
            format!(
                "event: message_delta\ndata: {}\n\n",
                json!({
                    "type": "message_delta",
                    "delta": { "stop_reason": "end_turn", "stop_sequence": null },
                    "usage": { "output_tokens": cached.completion_tokens }
                })
            ),
            "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n".to_string(),
        ]
        .concat();

        return HttpResponse::Ok()
            .content_type("text/event-stream")
            .insert_header(("Cache-Control", "no-cache"))
            .insert_header(("Connection", "keep-alive"))
            .insert_header(("X-Cache-Status", "HIT"))
            .body(chunks);
    }

    HttpResponse::Ok()
        .content_type("application/json")
        .insert_header(("X-Cache-Status", "HIT"))
        .json(&cached.response_json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cache_key_is_stable_and_order_sensitive() {
        let first = compute_cache_key(
            "openai",
            "gpt-4o",
            &json!({ "messages": [{ "role": "user", "content": "hi" }] }),
            "anon:up_1",
        );
        let second = compute_cache_key(
            "openai",
            "gpt-4o",
            &json!({ "messages": [{ "role": "user", "content": "hi" }] }),
            "anon:up_1",
        );
        assert_eq!(first, second);
        assert_eq!(first.len(), 64);

        let different_scope = compute_cache_key(
            "openai",
            "gpt-4o",
            &json!({ "messages": [{ "role": "user", "content": "hi" }] }),
            "anon:up_2",
        );
        assert_ne!(first, different_scope);
    }
}
