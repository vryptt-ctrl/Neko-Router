//! Response translation in both directions (JSON and full-message SSE).

use serde_json::{json, Map, Value};

use crate::features::compat::shared::parse_tool_input;
use crate::platform::util::{js_string, now_ms};

fn random_id(prefix: &str) -> String {
    format!("{prefix}_{}", uuid::Uuid::new_v4().simple())
}

fn created_seconds() -> i64 {
    now_ms() / 1000
}

// ---------------------------------------------------------------------------
// Anthropic -> OpenAI
// ---------------------------------------------------------------------------

pub fn map_anthropic_stop_reason(reason: Option<&str>, has_tool_use: bool) -> &'static str {
    if has_tool_use && reason != Some("max_tokens") {
        return "tool_calls";
    }
    match reason {
        Some("max_tokens") => "length",
        Some("tool_use") => "tool_calls",
        Some("refusal") | Some("content_filter") => "content_filter",
        _ => "stop",
    }
}

pub fn build_openai_usage(usage: &Value) -> Value {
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

    let mut payload = Map::new();
    payload.insert("prompt_tokens".into(), json!(prompt));
    payload.insert("completion_tokens".into(), json!(completion));
    payload.insert("total_tokens".into(), json!(prompt + completion));
    if cached > 0 {
        payload.insert(
            "prompt_tokens_details".into(),
            json!({ "cached_tokens": cached }),
        );
    }
    Value::Object(payload)
}

pub fn anthropic_to_openai_response(data: &Value, fallback_model: &str) -> Value {
    let content = data
        .get("content")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let mut text_parts = Vec::new();
    let mut reasoning_parts = Vec::new();
    let mut tool_calls = Vec::new();

    for block in content {
        match block.get("type").and_then(Value::as_str) {
            Some("text") => {
                if let Some(text) = block.get("text").and_then(Value::as_str) {
                    text_parts.push(text.to_string());
                }
            }
            Some("thinking") => {
                if let Some(thinking) = block.get("thinking").and_then(Value::as_str) {
                    reasoning_parts.push(thinking.to_string());
                }
            }
            Some("tool_use") => {
                let id = block
                    .get("id")
                    .and_then(Value::as_str)
                    .filter(|value| !value.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| random_id("call"));
                let name = block.get("name").and_then(Value::as_str).unwrap_or("");
                let arguments = serde_json::to_string(
                    block
                        .get("input")
                        .filter(|value| !value.is_null())
                        .unwrap_or(&json!({})),
                )
                .unwrap_or_else(|_| "{}".to_string());
                tool_calls.push(json!({
                    "id": id,
                    "type": "function",
                    "function": { "name": name, "arguments": arguments },
                }));
            }
            _ => {}
        }
    }

    let text = text_parts.join("");
    let reasoning = reasoning_parts.join("");

    let mut message = Map::new();
    message.insert("role".into(), json!("assistant"));
    message.insert(
        "content".into(),
        if !text.is_empty() {
            json!(text)
        } else if !tool_calls.is_empty() {
            Value::Null
        } else {
            json!("")
        },
    );
    if !reasoning.is_empty() {
        message.insert("reasoning_content".into(), json!(reasoning));
    }
    if !tool_calls.is_empty() {
        message.insert("tool_calls".into(), json!(tool_calls));
    }

    let id = match data.get("id").filter(|value| !value.is_null()) {
        Some(id) => js_string(id).replacen("msg_", "chatcmpl-", 1),
        None => random_id("chatcmpl"),
    };
    let model = match data.get("model").filter(|value| !value.is_null()) {
        Some(model) => js_string(model),
        None => fallback_model.to_string(),
    };
    let stop_reason = data.get("stop_reason").and_then(Value::as_str);

    json!({
        "id": id,
        "object": "chat.completion",
        "created": created_seconds(),
        "model": model,
        "choices": [{
            "index": 0,
            "message": Value::Object(message),
            "finish_reason": map_anthropic_stop_reason(stop_reason, !tool_calls_empty(data)),
            "logprobs": null,
        }],
        "usage": build_openai_usage(data.get("usage").unwrap_or(&Value::Null)),
    })
}

fn tool_calls_empty(data: &Value) -> bool {
    !data
        .get("content")
        .and_then(Value::as_array)
        .map(|blocks| {
            blocks
                .iter()
                .any(|block| block.get("type").and_then(Value::as_str) == Some("tool_use"))
        })
        .unwrap_or(false)
}

pub fn anthropic_message_to_openai_sse(message: &Value) -> String {
    let content = message
        .get("content")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let mut text_parts = Vec::new();
    let mut reasoning_parts = Vec::new();
    let mut tool_calls = Vec::new();

    for block in content {
        match block.get("type").and_then(Value::as_str) {
            Some("text") => {
                if let Some(text) = block.get("text").and_then(Value::as_str) {
                    text_parts.push(text.to_string());
                }
            }
            Some("thinking") => {
                if let Some(thinking) = block.get("thinking").and_then(Value::as_str) {
                    reasoning_parts.push(thinking.to_string());
                }
            }
            Some("tool_use") => {
                let id = block
                    .get("id")
                    .and_then(Value::as_str)
                    .filter(|value| !value.is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| random_id("call"));
                let name = block.get("name").and_then(Value::as_str).unwrap_or("");
                let arguments = serde_json::to_string(
                    block
                        .get("input")
                        .filter(|value| !value.is_null())
                        .unwrap_or(&json!({})),
                )
                .unwrap_or_else(|_| "{}".to_string());
                tool_calls.push(json!({
                    "id": id,
                    "type": "function",
                    "function": { "name": name, "arguments": arguments },
                }));
            }
            _ => {}
        }
    }

    let id = match message.get("id").filter(|value| !value.is_null()) {
        Some(id) => js_string(id).replacen("msg_", "chatcmpl-", 1),
        None => random_id("chatcmpl"),
    };
    let created = created_seconds();
    let model = message.get("model").map(js_string).unwrap_or_default();

    let mut chunks: Vec<String> = Vec::new();
    let mut push = |delta: Value, finish_reason: Value, usage: Option<Value>| {
        let mut payload = Map::new();
        payload.insert("id".into(), json!(id));
        payload.insert("object".into(), json!("chat.completion.chunk"));
        payload.insert("created".into(), json!(created));
        payload.insert("model".into(), json!(model));
        payload.insert(
            "choices".into(),
            json!([{ "index": 0, "delta": delta, "finish_reason": finish_reason }]),
        );
        if let Some(usage) = usage {
            payload.insert("usage".into(), usage);
        }
        chunks.push(format!("data: {}\n\n", Value::Object(payload)));
    };

    push(json!({ "role": "assistant" }), Value::Null, None);

    let reasoning = reasoning_parts.join("");
    if !reasoning.is_empty() {
        push(json!({ "reasoning_content": reasoning }), Value::Null, None);
    }
    let text = text_parts.join("");
    if !text.is_empty() {
        push(json!({ "content": text }), Value::Null, None);
    }
    for (index, call) in tool_calls.iter().enumerate() {
        push(
            json!({
                "tool_calls": [{
                    "index": index,
                    "id": call["id"],
                    "type": "function",
                    "function": {
                        "name": call["function"]["name"],
                        "arguments": call["function"]["arguments"],
                    },
                }],
            }),
            Value::Null,
            None,
        );
    }

    let stop_reason = message.get("stop_reason").and_then(Value::as_str);
    push(
        json!({}),
        json!(map_anthropic_stop_reason(
            stop_reason,
            !tool_calls.is_empty()
        )),
        Some(build_openai_usage(
            message.get("usage").unwrap_or(&Value::Null),
        )),
    );
    chunks.push("data: [DONE]\n\n".to_string());

    chunks.join("")
}

// ---------------------------------------------------------------------------
// OpenAI -> Anthropic
// ---------------------------------------------------------------------------

pub fn map_stop_reason(reason: Option<&str>, has_tool_use: bool) -> &'static str {
    match reason {
        Some("length") => "max_tokens",
        Some("tool_calls") | Some("function_call") => "tool_use",
        Some("content_filter") => "end_turn",
        Some("stop") => {
            if has_tool_use {
                "tool_use"
            } else {
                "end_turn"
            }
        }
        _ => {
            if has_tool_use {
                "tool_use"
            } else {
                "end_turn"
            }
        }
    }
}

fn usage_from_openai(usage: &Value) -> Value {
    let input = usage
        .get("prompt_tokens")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let output = usage
        .get("completion_tokens")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let cached = usage
        .pointer("/prompt_tokens_details/cached_tokens")
        .and_then(Value::as_i64)
        .unwrap_or(0);

    let mut result = Map::new();
    result.insert("input_tokens".into(), json!(input));
    result.insert("output_tokens".into(), json!(output));
    if cached > 0 {
        result.insert("cache_read_input_tokens".into(), json!(cached));
    }
    Value::Object(result)
}

pub fn openai_to_anthropic_response(data: &Value, fallback_model: &str) -> Value {
    let choice = data
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|choices| choices.first())
        .cloned()
        .unwrap_or(Value::Null);
    let message = choice.get("message").cloned().unwrap_or_else(|| json!({}));
    let mut content: Vec<Value> = Vec::new();

    match message.get("content") {
        Some(Value::String(text)) if !text.is_empty() => {
            content.push(json!({ "type": "text", "text": text }));
        }
        Some(Value::Array(parts)) => {
            let text: String = parts
                .iter()
                .map(|part| match part {
                    Value::String(text) => text.clone(),
                    other => other
                        .get("text")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string(),
                })
                .collect();
            if !text.is_empty() {
                content.push(json!({ "type": "text", "text": text }));
            }
        }
        _ => {}
    }

    if let Some(tool_calls) = message.get("tool_calls").and_then(Value::as_array) {
        for call in tool_calls {
            let id = call
                .get("id")
                .and_then(Value::as_str)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| random_id("toolu"));
            let name = call
                .pointer("/function/name")
                .and_then(Value::as_str)
                .unwrap_or("");
            let input =
                parse_tool_input(call.pointer("/function/arguments").unwrap_or(&Value::Null));
            content.push(json!({
                "type": "tool_use", "id": id, "name": name, "input": input,
            }));
        }
    }

    if let Some(function_call) = message.get("function_call") {
        let name = function_call
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("");
        let input = parse_tool_input(function_call.get("arguments").unwrap_or(&Value::Null));
        content.push(json!({
            "type": "tool_use", "id": random_id("toolu"), "name": name, "input": input,
        }));
    }

    let has_text = content
        .iter()
        .any(|block| block.get("type").and_then(Value::as_str) == Some("text"));
    if !has_text {
        if let Some(refusal) = message.get("refusal").and_then(Value::as_str) {
            if !refusal.is_empty() {
                content.push(json!({ "type": "text", "text": refusal }));
            }
        }
    }

    let has_tool_use = content
        .iter()
        .any(|block| block.get("type").and_then(Value::as_str) == Some("tool_use"));

    let id = match data.get("id").filter(|value| !value.is_null()) {
        Some(id) => format!("msg_{}", js_string(id).replacen("chatcmpl-", "", 1)),
        None => random_id("msg"),
    };
    let model = match data.get("model").filter(|value| !value.is_null()) {
        Some(model) => js_string(model),
        None => fallback_model.to_string(),
    };

    json!({
        "id": id,
        "type": "message",
        "role": "assistant",
        "model": model,
        "content": content,
        "stop_reason": map_stop_reason(choice.get("finish_reason").and_then(Value::as_str), has_tool_use),
        "stop_sequence": null,
        "usage": usage_from_openai(data.get("usage").unwrap_or(&Value::Null)),
    })
}

fn event(event_type: &str, data: Value) -> String {
    format!("event: {event_type}\ndata: {data}\n\n")
}

pub fn anthropic_message_to_sse(message: &Value) -> String {
    let usage = message.get("usage").cloned().unwrap_or_else(|| json!({}));
    let mut parts: Vec<String> = Vec::new();

    let mut start_message = message.as_object().cloned().unwrap_or_default();
    start_message.insert("content".into(), json!([]));
    start_message.insert("stop_reason".into(), Value::Null);
    start_message.insert("stop_sequence".into(), Value::Null);
    start_message.insert(
        "usage".into(),
        json!({
            "input_tokens": usage.get("input_tokens").and_then(Value::as_i64).unwrap_or(0),
            "output_tokens": 0,
        }),
    );

    parts.push(event(
        "message_start",
        json!({ "type": "message_start", "message": Value::Object(start_message) }),
    ));

    if let Some(content) = message.get("content").and_then(Value::as_array) {
        for (index, block) in content.iter().enumerate() {
            match block.get("type").and_then(Value::as_str) {
                Some("text") => {
                    parts.push(event(
                        "content_block_start",
                        json!({
                            "type": "content_block_start",
                            "index": index,
                            "content_block": { "type": "text", "text": "" },
                        }),
                    ));
                    if let Some(text) = block.get("text").and_then(Value::as_str) {
                        if !text.is_empty() {
                            parts.push(event(
                                "content_block_delta",
                                json!({
                                    "type": "content_block_delta",
                                    "index": index,
                                    "delta": { "type": "text_delta", "text": text },
                                }),
                            ));
                        }
                    }
                    parts.push(event(
                        "content_block_stop",
                        json!({ "type": "content_block_stop", "index": index }),
                    ));
                }
                Some("tool_use") => {
                    parts.push(event(
                        "content_block_start",
                        json!({
                            "type": "content_block_start",
                            "index": index,
                            "content_block": {
                                "type": "tool_use",
                                "id": block.get("id").cloned().unwrap_or(Value::Null),
                                "name": block.get("name").cloned().unwrap_or(Value::Null),
                                "input": {},
                            },
                        }),
                    ));
                    parts.push(event(
                        "content_block_delta",
                        json!({
                            "type": "content_block_delta",
                            "index": index,
                            "delta": {
                                "type": "input_json_delta",
                                "partial_json": serde_json::to_string(
                                    block.get("input").unwrap_or(&json!({}))
                                ).unwrap_or_else(|_| "{}".to_string()),
                            },
                        }),
                    ));
                    parts.push(event(
                        "content_block_stop",
                        json!({ "type": "content_block_stop", "index": index }),
                    ));
                }
                _ => {}
            }
        }
    }

    let mut delta_usage = Map::new();
    delta_usage.insert(
        "output_tokens".into(),
        json!(usage
            .get("output_tokens")
            .and_then(Value::as_i64)
            .unwrap_or(0)),
    );
    if let Some(input) = usage
        .get("input_tokens")
        .filter(|value| !js_falsy_number(value))
    {
        delta_usage.insert("input_tokens".into(), input.clone());
    }
    if let Some(cached) = usage
        .get("cache_read_input_tokens")
        .filter(|value| !js_falsy_number(value))
    {
        delta_usage.insert("cache_read_input_tokens".into(), cached.clone());
    }

    parts.push(event(
        "message_delta",
        json!({
            "type": "message_delta",
            "delta": {
                "stop_reason": message.get("stop_reason").cloned().unwrap_or(json!("end_turn")),
                "stop_sequence": null,
            },
            "usage": Value::Object(delta_usage),
        }),
    ));
    parts.push(event("message_stop", json!({ "type": "message_stop" })));

    parts.concat()
}

fn js_falsy_number(value: &Value) -> bool {
    match value {
        Value::Null => true,
        Value::Bool(value) => !value,
        Value::Number(number) => number.as_f64().map(|v| v == 0.0).unwrap_or(true),
        Value::String(value) => value.is_empty(),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn anthropic_response_converts_to_openai() {
        let data = json!({
            "id": "msg_123",
            "model": "claude-x",
            "content": [
                { "type": "text", "text": "hello" },
                { "type": "tool_use", "id": "tu_1", "name": "search", "input": { "q": "x" } }
            ],
            "stop_reason": "tool_use",
            "usage": { "input_tokens": 10, "output_tokens": 5, "cache_read_input_tokens": 2 }
        });

        let converted = anthropic_to_openai_response(&data, "fallback");
        assert_eq!(converted["id"], "chatcmpl-123");
        assert_eq!(converted["choices"][0]["finish_reason"], "tool_calls");
        assert_eq!(converted["choices"][0]["message"]["content"], "hello");
        assert_eq!(
            converted["choices"][0]["message"]["tool_calls"][0]["id"],
            "tu_1"
        );
        assert_eq!(converted["usage"]["total_tokens"], 15);
        assert_eq!(
            converted["usage"]["prompt_tokens_details"]["cached_tokens"],
            2
        );
    }

    #[test]
    fn openai_response_converts_to_anthropic() {
        let data = json!({
            "id": "chatcmpl-abc",
            "model": "gpt-x",
            "choices": [{
                "message": {
                    "role": "assistant",
                    "content": "hello",
                    "tool_calls": [{
                        "id": "call_1",
                        "function": { "name": "search", "arguments": "{\"q\":\"x\"}" }
                    }]
                },
                "finish_reason": "tool_calls"
            }],
            "usage": { "prompt_tokens": 10, "completion_tokens": 5 }
        });

        let converted = openai_to_anthropic_response(&data, "fallback");
        assert_eq!(converted["id"], "msg_abc");
        assert_eq!(converted["stop_reason"], "tool_use");
        assert_eq!(converted["content"][1]["input"]["q"], "x");
        assert_eq!(converted["usage"]["input_tokens"], 10);
        assert!(converted["usage"].get("cache_read_input_tokens").is_none());
    }

    #[test]
    fn anthropic_message_to_openai_sse_ends_with_done() {
        let message = json!({
            "id": "msg_1",
            "model": "claude-x",
            "content": [{ "type": "text", "text": "hi" }],
            "stop_reason": "end_turn",
            "usage": { "input_tokens": 3, "output_tokens": 2 }
        });
        let sse = anthropic_message_to_openai_sse(&message);
        assert!(sse.contains("\"content\":\"hi\""));
        assert!(sse.trim_end().ends_with("data: [DONE]"));
    }

    #[test]
    fn anthropic_message_to_sse_emits_full_event_sequence() {
        let message = json!({
            "id": "msg_1",
            "model": "claude-x",
            "content": [{ "type": "text", "text": "hi" }],
            "stop_reason": "end_turn",
            "usage": { "input_tokens": 3, "output_tokens": 2 }
        });
        let sse = anthropic_message_to_sse(&message);
        for expected in [
            "event: message_start",
            "event: content_block_start",
            "event: content_block_delta",
            "event: content_block_stop",
            "event: message_delta",
            "event: message_stop",
        ] {
            assert!(sse.contains(expected), "missing {expected}");
        }
    }
}
