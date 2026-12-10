//! Streaming passthrough with SSE usage parsing for OpenAI and Anthropic.
//!
//! Chunks are forwarded byte-identical; only complete SSE lines are parsed for
//! telemetry. On natural end the telemetry row is recorded and the client key
//! quota is charged. On client abort nothing is recorded, matching the
//! `cancel()` behaviour of the TypeScript TransformStream.

use std::pin::Pin;
use std::time::Instant;

use bytes::Bytes;
use futures_util::{Stream, StreamExt};
use sqlx::SqlitePool;

use crate::db::models::ClientKey;
use crate::services::telemetry::active::OwnedActiveRequest;
use crate::services::telemetry::{self, TelemetryEvent};
use crate::sse::SseLineReader;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StreamFormat {
    OpenAi,
    Anthropic,
}

pub struct StreamMeta {
    pub format: StreamFormat,
    pub model: String,
    pub upstream_key_id: String,
    pub client_key: Option<ClientKey>,
    pub status_code: u16,
    pub started: Instant,
    pub active: Option<OwnedActiveRequest>,
}

struct StreamState {
    inner: Pin<Box<dyn Stream<Item = Result<Bytes, reqwest::Error>> + Send>>,
    sse: SseLineReader,
    meta: StreamMeta,
    write_pool: SqlitePool,
    prompt_tokens: i64,
    completion_tokens: i64,
    cached_tokens: i64,
    total_tokens: i64,
    estimated_tokens: i64,
    current_event: String,
    finished: bool,
}

impl StreamState {
    fn process(&mut self, chunk: &[u8]) {
        if let Some(active) = &self.meta.active {
            active.touch();
        }
        for line in self.sse.push(chunk) {
            match self.meta.format {
                StreamFormat::OpenAi => self.process_openai_line(&line),
                StreamFormat::Anthropic => self.process_anthropic_line(&line),
            }
        }
    }

    fn process_openai_line(&mut self, line: &str) {
        let trimmed = line.trim();
        if !trimmed.starts_with("data:") {
            return;
        }
        let data = trimmed[5..].trim();
        if data == "[DONE]" {
            return;
        }
        let Ok(parsed) = serde_json::from_str::<serde_json::Value>(data) else {
            return;
        };

        if let Some(usage) = parsed.get("usage").filter(|value| !value.is_null()) {
            if let Some(value) = usage
                .get("prompt_tokens")
                .and_then(serde_json::Value::as_i64)
                .filter(|value| *value != 0)
            {
                self.prompt_tokens = value;
            }
            if let Some(value) = usage
                .get("completion_tokens")
                .and_then(serde_json::Value::as_i64)
                .filter(|value| *value != 0)
            {
                self.completion_tokens = value;
            }
            if let Some(value) = usage
                .get("total_tokens")
                .and_then(serde_json::Value::as_i64)
                .filter(|value| *value != 0)
            {
                self.total_tokens = value;
            }
            let cached = usage
                .pointer("/prompt_tokens_details/cached_tokens")
                .and_then(serde_json::Value::as_i64)
                .or_else(|| {
                    usage
                        .get("cached_tokens")
                        .and_then(serde_json::Value::as_i64)
                });
            if let Some(cached) = cached {
                self.cached_tokens = cached;
            }
        }

        if parsed
            .pointer("/choices/0/delta/content")
            .map(|value| !value.is_null())
            .unwrap_or(false)
        {
            self.estimated_tokens += 1;
        }
    }

    fn process_anthropic_line(&mut self, line: &str) {
        let trimmed = line.trim();
        if let Some(event) = trimmed.strip_prefix("event:") {
            self.current_event = event.trim().to_string();
            return;
        }
        let Some(data) = trimmed.strip_prefix("data:") else {
            return;
        };
        let data = data.trim();
        if data.is_empty() {
            return;
        }
        let Ok(parsed) = serde_json::from_str::<serde_json::Value>(data) else {
            return;
        };

        if self.current_event == "message_start" {
            if let Some(usage) = parsed.pointer("/message/usage") {
                if let Some(value) = usage
                    .get("input_tokens")
                    .and_then(serde_json::Value::as_i64)
                    .filter(|value| *value != 0)
                {
                    self.prompt_tokens = value;
                }
                if let Some(value) = usage
                    .get("cache_read_input_tokens")
                    .and_then(serde_json::Value::as_i64)
                {
                    self.cached_tokens = value;
                }
            }
        } else if self.current_event == "message_delta" {
            if let Some(value) = parsed
                .pointer("/usage/output_tokens")
                .and_then(serde_json::Value::as_i64)
                .filter(|value| *value != 0)
            {
                self.completion_tokens = value;
            }
        }
    }

    fn finish(&mut self) {
        if self.finished {
            return;
        }
        self.finished = true;
        self.meta.active.take();

        let duration_ms = self.meta.started.elapsed().as_millis() as i64;
        let (provider, endpoint, final_tokens) = match self.meta.format {
            StreamFormat::OpenAi => {
                if self.total_tokens == 0 && self.estimated_tokens > 0 {
                    self.completion_tokens = self.estimated_tokens;
                    self.total_tokens = self.completion_tokens;
                }
                let final_tokens = if self.total_tokens != 0 {
                    self.total_tokens
                } else {
                    self.prompt_tokens + self.completion_tokens
                };
                ("openai", "/v1/chat/completions", final_tokens)
            }
            StreamFormat::Anthropic => (
                "anthropic",
                "/v1/messages",
                self.prompt_tokens + self.completion_tokens,
            ),
        };

        let event = TelemetryEvent {
            client_key_id: self.meta.client_key.as_ref().map(|key| key.id.clone()),
            client_key_name: self.meta.client_key.as_ref().map(|key| key.name.clone()),
            upstream_key_id: Some(self.meta.upstream_key_id.clone()),
            provider: provider.to_string(),
            endpoint: endpoint.to_string(),
            model: self.meta.model.clone(),
            prompt_tokens: self.prompt_tokens,
            completion_tokens: self.completion_tokens,
            cached_tokens: self.cached_tokens,
            total_tokens: final_tokens,
            status_code: self.meta.status_code as i64,
            duration_ms,
            is_streaming: true,
            error_message: None,
        };

        let pool = self.write_pool.clone();
        tokio::spawn(async move {
            if let Err(error) = telemetry::persist_telemetry(&pool, &event).await {
                tracing::error!(%error, "failed to record stream telemetry");
            }
        });

        if let Some(client_key) = &self.meta.client_key {
            let pool = self.write_pool.clone();
            let id = client_key.id.clone();
            tokio::spawn(async move {
                let _ = telemetry::increment_client_key_tokens(&pool, &id, final_tokens).await;
            });
        }
    }
}

impl Drop for StreamState {
    fn drop(&mut self) {
        // Aborted stream: nothing is recorded, matching TypeScript `cancel()`.
        self.finished = true;
    }
}

pub fn stream_body(
    inner: impl Stream<Item = Result<Bytes, reqwest::Error>> + Send + 'static,
    meta: StreamMeta,
    write_pool: SqlitePool,
) -> impl Stream<Item = Result<Bytes, actix_web::Error>> {
    let state = StreamState {
        inner: Box::pin(inner),
        sse: SseLineReader::new(),
        meta,
        write_pool,
        prompt_tokens: 0,
        completion_tokens: 0,
        cached_tokens: 0,
        total_tokens: 0,
        estimated_tokens: 0,
        current_event: String::new(),
        finished: false,
    };

    futures_util::stream::unfold(state, |mut state| async move {
        match state.inner.next().await {
            Some(Ok(chunk)) => {
                state.process(&chunk);
                Some((Ok::<Bytes, actix_web::Error>(chunk), state))
            }
            Some(Err(error)) => {
                state.finish();
                Some((
                    Err(actix_web::error::ErrorInternalServerError(error)),
                    state,
                ))
            }
            None => {
                state.finish();
                None
            }
        }
    })
}
