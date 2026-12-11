//! Cross-format response adapters, ported from
//! `src/services/proxy/response-adapters.ts`.
//!
//! The compat translators are pure state machines; this module wraps them
//! around `HttpResponse` bodies (buffered JSON or live SSE streams).

use std::collections::VecDeque;
use std::pin::Pin;
use std::task::{Context, Poll};

use actix_web::body::{to_bytes, BoxBody, MessageBody};
use actix_web::http::header::{HeaderName, CONTENT_TYPE};
use actix_web::http::StatusCode;
use actix_web::HttpResponse;
use bytes::Bytes;
use futures_util::{Stream, StreamExt};
use serde_json::json;

use crate::features::compat::response::{
    anthropic_message_to_openai_sse, anthropic_message_to_sse, anthropic_to_openai_response,
    openai_to_anthropic_response,
};
use crate::features::compat::stream::{AnthropicToOpenAiStream, OpenAiToAnthropicStream};
use crate::platform::util::js_string;

trait SseTranslator: Send + 'static {
    fn push(&mut self, chunk: &[u8]) -> Vec<u8>;
    fn finish(&mut self) -> Vec<u8>;
}

impl SseTranslator for AnthropicToOpenAiStream {
    fn push(&mut self, chunk: &[u8]) -> Vec<u8> {
        AnthropicToOpenAiStream::push(self, chunk)
    }
    fn finish(&mut self) -> Vec<u8> {
        AnthropicToOpenAiStream::finish(self)
    }
}

impl SseTranslator for OpenAiToAnthropicStream {
    fn push(&mut self, chunk: &[u8]) -> Vec<u8> {
        OpenAiToAnthropicStream::push(self, chunk)
    }
    fn finish(&mut self) -> Vec<u8> {
        OpenAiToAnthropicStream::finish(self)
    }
}

struct BodyStream {
    body: BoxBody,
}

impl Stream for BodyStream {
    type Item = Result<Bytes, actix_web::Error>;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        match Pin::new(&mut self.body).poll_next(cx) {
            Poll::Ready(Some(Ok(bytes))) => Poll::Ready(Some(Ok(bytes))),
            Poll::Ready(Some(Err(error))) => {
                Poll::Ready(Some(Err(actix_web::error::ErrorInternalServerError(error))))
            }
            Poll::Ready(None) => Poll::Ready(None),
            Poll::Pending => Poll::Pending,
        }
    }
}

fn translate_stream(
    body: BoxBody,
    translator: Box<dyn SseTranslator>,
) -> impl Stream<Item = Result<Bytes, actix_web::Error>> {
    let inner = BodyStream { body };
    futures_util::stream::unfold(
        (inner, translator, VecDeque::<Bytes>::new(), false),
        |(mut inner, mut translator, mut pending, mut done)| async move {
            loop {
                if let Some(item) = pending.pop_front() {
                    return Some((Ok(item), (inner, translator, pending, done)));
                }
                if done {
                    return None;
                }

                match inner.next().await {
                    Some(Ok(chunk)) => {
                        let output = translator.push(&chunk);
                        if !output.is_empty() {
                            pending.push_back(Bytes::from(output));
                        }
                    }
                    Some(Err(error)) => {
                        done = true;
                        return Some((Err(error), (inner, translator, pending, done)));
                    }
                    None => {
                        done = true;
                        let output = translator.finish();
                        if !output.is_empty() {
                            pending.push_back(Bytes::from(output));
                        }
                    }
                }
            }
        },
    )
}

fn cache_status_headers(
    headers: &mut Vec<(HeaderName, String)>,
    response_headers: &actix_web::http::header::HeaderMap,
) {
    if let Some(value) = response_headers
        .get("X-Cache-Status")
        .and_then(|v| v.to_str().ok())
    {
        headers.push((HeaderName::from_static("x-cache-status"), value.to_string()));
    }
}

fn sse_response(
    status: StatusCode,
    body: impl Stream<Item = Result<Bytes, actix_web::Error>> + 'static,
    extra: Vec<(HeaderName, String)>,
) -> HttpResponse {
    let mut builder = HttpResponse::build(status);
    builder
        .content_type("text/event-stream")
        .insert_header(("Cache-Control", "no-cache"))
        .insert_header(("Connection", "keep-alive"))
        .insert_header(("X-Accel-Buffering", "no"));
    for (name, value) in extra {
        builder.insert_header((name, value));
    }
    builder.streaming(body)
}

fn error_type_for_status(status: StatusCode) -> &'static str {
    if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
        "authentication_error"
    } else if status == StatusCode::TOO_MANY_REQUESTS {
        "rate_limit_error"
    } else if status.is_client_error() {
        "invalid_request_error"
    } else {
        "api_error"
    }
}

async fn response_parts(
    response: HttpResponse,
) -> (StatusCode, actix_web::http::header::HeaderMap, BoxBody) {
    let (head, body) = response.into_parts();
    (head.status(), head.headers().clone(), body)
}

pub async fn adapt_anthropic_response_to_openai(
    response: HttpResponse,
    target_model: &str,
    wants_stream: bool,
) -> HttpResponse {
    let (status, headers, body) = response_parts(response).await;
    let mut extra = Vec::new();
    cache_status_headers(&mut extra, &headers);

    if !status.is_success() {
        let bytes = to_bytes(body).await.unwrap_or_default();
        let text = String::from_utf8_lossy(&bytes).to_string();
        let mut message = text.clone();
        let mut error_type = "api_error".to_string();

        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&text) {
            message = parsed
                .pointer("/error/message")
                .or_else(|| parsed.get("message"))
                .map(js_string)
                .unwrap_or_else(|| text.clone());
            match parsed.pointer("/error/type").and_then(|v| v.as_str()) {
                Some("authentication_error") => error_type = "authentication_error".to_string(),
                Some("rate_limit_error") => error_type = "rate_limit_error".to_string(),
                Some("invalid_request_error") => error_type = "invalid_request_error".to_string(),
                _ => {}
            }
        }

        let mapped = error_type_for_status(status);
        if mapped != "api_error" {
            error_type = mapped.to_string();
        }

        return HttpResponse::build(status).json(json!({
            "error": { "message": message, "type": error_type, "code": "upstream_error" }
        }));
    }

    let content_type = headers
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_string();

    if content_type.contains("text/event-stream") {
        let translator = Box::new(AnthropicToOpenAiStream::new(target_model));
        return sse_response(status, translate_stream(body, translator), extra);
    }

    let bytes = to_bytes(body).await.unwrap_or_default();
    let Ok(data) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
        return HttpResponse::build(status)
            .content_type("application/json")
            .body(bytes);
    };

    if wants_stream {
        let payload = anthropic_message_to_openai_sse(&data);
        return sse_response(
            status,
            futures_util::stream::once(async move { Ok(Bytes::from(payload)) }),
            extra,
        );
    }

    HttpResponse::build(status)
        .content_type("application/json")
        .json(&anthropic_to_openai_response(&data, target_model))
}

pub async fn adapt_openai_response_to_anthropic(
    response: HttpResponse,
    target_model: &str,
    estimated_input_tokens: i64,
    wants_stream: bool,
) -> HttpResponse {
    let (status, headers, body) = response_parts(response).await;
    let mut extra = Vec::new();
    cache_status_headers(&mut extra, &headers);

    if !status.is_success() {
        let bytes = to_bytes(body).await.unwrap_or_default();
        let text = String::from_utf8_lossy(&bytes).to_string();
        let mut message = text.clone();

        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&text) {
            message = parsed
                .pointer("/error/message")
                .or_else(|| parsed.get("message"))
                .map(js_string)
                .unwrap_or_else(|| text.clone());
        }

        let error_type = error_type_for_status(status);
        return HttpResponse::build(status).json(json!({
            "type": "error",
            "error": { "type": error_type, "message": message }
        }));
    }

    let content_type = headers
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_string();

    if content_type.contains("text/event-stream") {
        let translator = Box::new(OpenAiToAnthropicStream::new(
            target_model,
            estimated_input_tokens,
        ));
        return sse_response(status, translate_stream(body, translator), extra);
    }

    let bytes = to_bytes(body).await.unwrap_or_default();
    let Ok(data) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
        return HttpResponse::build(status)
            .content_type("application/json")
            .body(bytes);
    };

    let anthropic_response = openai_to_anthropic_response(&data, target_model);

    if wants_stream {
        let payload = anthropic_message_to_sse(&anthropic_response);
        return sse_response(
            status,
            futures_util::stream::once(async move { Ok(Bytes::from(payload)) }),
            extra,
        );
    }

    HttpResponse::build(status)
        .content_type("application/json")
        .json(&anthropic_response)
}
