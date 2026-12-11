//! SSE stream translation in both directions.
//!
//! Implemented as state machines (`push` + `finish`) so they can be tested
//! without an HTTP layer and later wrapped in a `Stream` for the proxy.

use std::collections::HashMap;

use serde_json::{json, Map, Value};

use crate::features::compat::response::{
    build_openai_usage, map_anthropic_stop_reason, map_stop_reason,
};
use crate::platform::sse::SseLineReader;

fn random_id(prefix: &str) -> String {
    format!("{prefix}_{}", uuid::Uuid::new_v4().simple())
}

fn js_len(value: &str) -> i64 {
    value.encode_utf16().count() as i64
}

fn merge_object(base: &mut Value, patch: &Value) {
    if let (Some(base), Some(patch)) = (base.as_object_mut(), patch.as_object()) {
        for (key, value) in patch {
            base.insert(key.clone(), value.clone());
        }
    }
}

// ---------------------------------------------------------------------------
// Anthropic SSE -> OpenAI SSE
// ---------------------------------------------------------------------------

struct OpenAiToolBlock {
    tool_index: i64,
}

pub struct AnthropicToOpenAiStream {
    sse: SseLineReader,
    current_event: String,
    started: bool,
    finalized: bool,
    model: String,
    message_id: String,
    created: i64,
    stop_reason: Option<String>,
    usage: Value,
    next_tool_index: i64,
    tool_blocks: HashMap<i64, OpenAiToolBlock>,
    output: String,
}

impl AnthropicToOpenAiStream {
    pub fn new(fallback_model: &str) -> Self {
        Self {
            sse: SseLineReader::new(),
            current_event: String::new(),
            started: false,
            finalized: false,
            model: fallback_model.to_string(),
            message_id: random_id("chatcmpl"),
            created: crate::platform::util::now_ms() / 1000,
            stop_reason: None,
            usage: json!({}),
            next_tool_index: 0,
            tool_blocks: HashMap::new(),
            output: String::new(),
        }
    }

    fn emit_payload(&mut self, payload: Value) {
        self.output.push_str(&format!("data: {payload}\n\n"));
    }

    fn emit_chunk(&mut self, delta: Value, finish_reason: Value, include_usage: bool) {
        let mut payload = Map::new();
        payload.insert("id".into(), json!(self.message_id));
        payload.insert("object".into(), json!("chat.completion.chunk"));
        payload.insert("created".into(), json!(self.created));
        payload.insert("model".into(), json!(self.model));
        payload.insert(
            "choices".into(),
            json!([{ "index": 0, "delta": delta, "finish_reason": finish_reason }]),
        );
        if include_usage {
            payload.insert("usage".into(), build_openai_usage(&self.usage));
        }
        self.emit_payload(Value::Object(payload));
    }

    fn ensure_started(&mut self) {
        if self.started {
            return;
        }
        self.started = true;
        self.emit_chunk(json!({ "role": "assistant" }), Value::Null, false);
    }

    fn finalize(&mut self) {
        if self.finalized {
            return;
        }
        self.finalized = true;
        self.ensure_started();
        let finish_reason =
            map_anthropic_stop_reason(self.stop_reason.as_deref(), !self.tool_blocks.is_empty());
        self.emit_chunk(json!({}), json!(finish_reason), true);
        self.output.push_str("data: [DONE]\n\n");
    }

    fn process_event(&mut self, event_name: &str, data_str: &str) {
        if data_str.is_empty() {
            return;
        }
        let Ok(parsed) = serde_json::from_str::<Value>(data_str) else {
            return;
        };

        let parsed_type = parsed.get("type").and_then(Value::as_str).unwrap_or("");
        let event_type = if event_name.is_empty() {
            parsed_type
        } else {
            event_name
        };

        if event_type == "error" || parsed_type == "error" {
            if self.finalized {
                return;
            }
            self.finalized = true;
            let message = parsed
                .pointer("/error/message")
                .and_then(Value::as_str)
                .map(str::to_string)
                .or_else(|| {
                    parsed
                        .get("error")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                })
                .unwrap_or_else(|| "Upstream error".to_string());
            self.emit_payload(json!({
                "error": { "message": message, "type": "api_error" }
            }));
            self.output.push_str("data: [DONE]\n\n");
            return;
        }

        if event_type == "ping" {
            return;
        }

        if event_type == "message_start" {
            let message = parsed.get("message").cloned().unwrap_or_else(|| json!({}));
            if let Some(id) = message.get("id").filter(|value| !value.is_null()) {
                self.message_id =
                    crate::platform::util::js_string(id).replacen("msg_", "chatcmpl-", 1);
            }
            if let Some(model) = message.get("model").filter(|value| !value.is_null()) {
                self.model = crate::platform::util::js_string(model);
            }
            if let Some(usage) = message.get("usage") {
                merge_object(&mut self.usage, usage);
            }
            self.ensure_started();
            return;
        }

        self.ensure_started();

        match event_type {
            "content_block_start" => {
                let block = parsed
                    .get("content_block")
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                let block_index = parsed.get("index").and_then(Value::as_i64).unwrap_or(0);

                if block.get("type").and_then(Value::as_str) == Some("tool_use") {
                    let tool_index = self.next_tool_index;
                    self.next_tool_index += 1;
                    let id = block
                        .get("id")
                        .and_then(Value::as_str)
                        .filter(|value| !value.is_empty())
                        .map(str::to_string)
                        .unwrap_or_else(|| random_id("call"));
                    let name = block
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();

                    self.emit_chunk(
                        json!({
                            "tool_calls": [{
                                "index": tool_index,
                                "id": id,
                                "type": "function",
                                "function": { "name": name, "arguments": "" },
                            }],
                        }),
                        Value::Null,
                        false,
                    );

                    self.tool_blocks
                        .insert(block_index, OpenAiToolBlock { tool_index });
                }
            }
            "content_block_delta" => {
                let delta = parsed.get("delta").cloned().unwrap_or_else(|| json!({}));
                match delta.get("type").and_then(Value::as_str) {
                    Some("text_delta") => {
                        if let Some(text) = delta
                            .get("text")
                            .and_then(Value::as_str)
                            .filter(|text| !text.is_empty())
                        {
                            self.emit_chunk(json!({ "content": text }), Value::Null, false);
                        }
                    }
                    Some("thinking_delta") => {
                        if let Some(thinking) = delta
                            .get("thinking")
                            .and_then(Value::as_str)
                            .filter(|text| !text.is_empty())
                        {
                            self.emit_chunk(
                                json!({ "reasoning_content": thinking }),
                                Value::Null,
                                false,
                            );
                        }
                    }
                    Some("input_json_delta") => {
                        if let Some(partial) = delta
                            .get("partial_json")
                            .and_then(Value::as_str)
                            .filter(|text| !text.is_empty())
                        {
                            let block_index =
                                parsed.get("index").and_then(Value::as_i64).unwrap_or(0);
                            let tool_index = self
                                .tool_blocks
                                .get(&block_index)
                                .map(|block| block.tool_index)
                                .unwrap_or(0);
                            self.emit_chunk(
                                json!({
                                    "tool_calls": [{
                                        "index": tool_index,
                                        "function": { "arguments": partial },
                                    }],
                                }),
                                Value::Null,
                                false,
                            );
                        }
                    }
                    _ => {}
                }
            }
            "message_delta" => {
                if let Some(reason) = parsed
                    .pointer("/delta/stop_reason")
                    .and_then(Value::as_str)
                    .filter(|value| !value.is_empty())
                {
                    self.stop_reason = Some(reason.to_string());
                }
                if let Some(usage) = parsed.get("usage") {
                    merge_object(&mut self.usage, usage);
                }
            }
            "message_stop" => self.finalize(),
            _ => {}
        }
    }

    pub fn push(&mut self, chunk: &[u8]) -> Vec<u8> {
        if self.finalized {
            return Vec::new();
        }
        for line in self.sse.push(chunk) {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Some(event) = trimmed.strip_prefix("event:") {
                self.current_event = event.trim().to_string();
                continue;
            }
            if let Some(data) = trimmed.strip_prefix("data:") {
                let event = self.current_event.clone();
                self.process_event(&event, data.trim());
                self.current_event.clear();
            }
        }
        std::mem::take(&mut self.output).into_bytes()
    }

    pub fn finish(&mut self) -> Vec<u8> {
        for line in self.sse.flush() {
            let trimmed = line.trim();
            if let Some(data) = trimmed.strip_prefix("data:") {
                let event = self.current_event.clone();
                self.process_event(&event, data.trim());
            }
        }
        self.finalize();
        std::mem::take(&mut self.output).into_bytes()
    }
}

// ---------------------------------------------------------------------------
// OpenAI SSE -> Anthropic SSE
// ---------------------------------------------------------------------------

struct AnthropicToolBlock {
    key: i64,
    index: i64,
    id: String,
    name: String,
}

struct Usage {
    input: i64,
    output: i64,
    cached: i64,
}

pub struct OpenAiToAnthropicStream {
    sse: SseLineReader,
    started: bool,
    errored: bool,
    finalized: bool,
    text_block_index: Option<i64>,
    next_block_index: i64,
    has_tool_use: bool,
    stop_reason: Option<String>,
    output_chars: i64,
    resolved_model: String,
    tool_blocks: Vec<AnthropicToolBlock>,
    usage: Usage,
    message_id: String,
    estimated_input_tokens: i64,
    output: String,
}

impl OpenAiToAnthropicStream {
    pub fn new(fallback_model: &str, estimated_input_tokens: i64) -> Self {
        Self {
            sse: SseLineReader::new(),
            started: false,
            errored: false,
            finalized: false,
            text_block_index: None,
            next_block_index: 0,
            has_tool_use: false,
            stop_reason: None,
            output_chars: 0,
            resolved_model: fallback_model.to_string(),
            tool_blocks: Vec::new(),
            usage: Usage {
                input: 0,
                output: 0,
                cached: 0,
            },
            message_id: random_id("msg"),
            estimated_input_tokens,
            output: String::new(),
        }
    }

    fn emit(&mut self, event: &str, data: Value) {
        self.output
            .push_str(&format!("event: {event}\ndata: {data}\n\n"));
    }

    fn ensure_started(&mut self) {
        if self.started {
            return;
        }
        self.started = true;
        let input_tokens = if self.usage.input != 0 {
            self.usage.input
        } else {
            self.estimated_input_tokens
        };
        self.emit(
            "message_start",
            json!({
                "type": "message_start",
                "message": {
                    "id": self.message_id,
                    "type": "message",
                    "role": "assistant",
                    "model": self.resolved_model,
                    "content": [],
                    "stop_reason": null,
                    "stop_sequence": null,
                    "usage": { "input_tokens": input_tokens, "output_tokens": 0 },
                },
            }),
        );
    }

    fn close_text_block(&mut self) {
        let Some(index) = self.text_block_index.take() else {
            return;
        };
        self.emit(
            "content_block_stop",
            json!({ "type": "content_block_stop", "index": index }),
        );
    }

    fn start_text_block(&mut self) {
        if self.text_block_index.is_some() {
            return;
        }
        let index = self.next_block_index;
        self.next_block_index += 1;
        self.text_block_index = Some(index);
        self.emit(
            "content_block_start",
            json!({
                "type": "content_block_start",
                "index": index,
                "content_block": { "type": "text", "text": "" },
            }),
        );
    }

    fn handle_tool_calls(&mut self, calls: Vec<Value>) {
        for call in calls {
            let key = call.get("index").and_then(Value::as_i64).unwrap_or(0);
            let position = self.tool_blocks.iter().position(|block| block.key == key);

            let position = match position {
                Some(position) => position,
                None => {
                    let name = call
                        .pointer("/function/name")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let id = call.get("id").and_then(Value::as_str).unwrap_or("");
                    if name.is_empty() && id.is_empty() {
                        continue;
                    }
                    self.close_text_block();
                    let block = AnthropicToolBlock {
                        key,
                        index: self.next_block_index,
                        id: if id.is_empty() {
                            random_id("toolu")
                        } else {
                            id.to_string()
                        },
                        name: name.to_string(),
                    };
                    self.next_block_index += 1;
                    self.has_tool_use = true;
                    self.emit(
                        "content_block_start",
                        json!({
                            "type": "content_block_start",
                            "index": block.index,
                            "content_block": {
                                "type": "tool_use",
                                "id": block.id,
                                "name": block.name,
                                "input": {},
                            },
                        }),
                    );
                    self.tool_blocks.push(block);
                    self.tool_blocks.len() - 1
                }
            };

            let block_index = self.tool_blocks[position].index;
            if let Some(arguments) = call.pointer("/function/arguments").and_then(Value::as_str) {
                if !arguments.is_empty() {
                    self.output_chars += js_len(arguments);
                    self.emit(
                        "content_block_delta",
                        json!({
                            "type": "content_block_delta",
                            "index": block_index,
                            "delta": { "type": "input_json_delta", "partial_json": arguments },
                        }),
                    );
                }
            }
        }
    }

    fn process_chunk(&mut self, data_str: &str) {
        if data_str.is_empty() || data_str == "[DONE]" {
            return;
        }
        let Ok(parsed) = serde_json::from_str::<Value>(data_str) else {
            return;
        };

        if let Some(error) = parsed.get("error").filter(|value| !value.is_null()) {
            if !self.errored {
                self.errored = true;
                let message = error
                    .get("message")
                    .and_then(Value::as_str)
                    .map(str::to_string)
                    .or_else(|| error.as_str().map(str::to_string))
                    .unwrap_or_else(|| "Upstream error".to_string());
                self.emit(
                    "error",
                    json!({
                        "type": "error",
                        "error": { "type": "api_error", "message": message },
                    }),
                );
            }
            return;
        }

        if let Some(model) = parsed.get("model").and_then(Value::as_str) {
            if !model.is_empty() {
                self.resolved_model = model.to_string();
            }
        }

        self.ensure_started();

        if let Some(usage) = parsed.get("usage").filter(|value| !value.is_null()) {
            if let Some(value) = usage.get("prompt_tokens").and_then(Value::as_i64) {
                self.usage.input = value;
            }
            if let Some(value) = usage.get("completion_tokens").and_then(Value::as_i64) {
                self.usage.output = value;
            }
            if let Some(cached) = usage
                .pointer("/prompt_tokens_details/cached_tokens")
                .and_then(Value::as_i64)
            {
                self.usage.cached = cached;
            }
        }

        let choice = parsed
            .get("choices")
            .and_then(Value::as_array)
            .and_then(|choices| choices.first())
            .cloned();
        let Some(choice) = choice else {
            return;
        };

        let delta = choice
            .get("delta")
            .or_else(|| choice.get("message"))
            .cloned()
            .unwrap_or_else(|| json!({}));

        let text_delta = delta
            .get("content")
            .and_then(Value::as_str)
            .or_else(|| delta.get("refusal").and_then(Value::as_str))
            .unwrap_or("");

        if !text_delta.is_empty() {
            self.output_chars += js_len(text_delta);
            self.start_text_block();
            let index = self.text_block_index.unwrap_or(0);
            self.emit(
                "content_block_delta",
                json!({
                    "type": "content_block_delta",
                    "index": index,
                    "delta": { "type": "text_delta", "text": text_delta },
                }),
            );
        }

        if let Some(calls) = delta
            .get("tool_calls")
            .and_then(Value::as_array)
            .filter(|calls| !calls.is_empty())
        {
            self.handle_tool_calls(calls.clone());
        } else if let Some(function_call) = delta.get("function_call") {
            self.handle_tool_calls(vec![json!({ "index": 0, "function": function_call })]);
        }

        if let Some(reason) = choice.get("finish_reason").filter(|value| !value.is_null()) {
            self.stop_reason = Some(crate::platform::util::js_string(reason));
        }
    }

    pub fn push(&mut self, chunk: &[u8]) -> Vec<u8> {
        if self.errored {
            return Vec::new();
        }
        for line in self.sse.push(chunk) {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with(':') || trimmed.starts_with("event:") {
                continue;
            }
            if let Some(data) = trimmed.strip_prefix("data:") {
                self.process_chunk(data.trim());
            }
        }
        std::mem::take(&mut self.output).into_bytes()
    }

    pub fn finish(&mut self) -> Vec<u8> {
        if self.finalized {
            return std::mem::take(&mut self.output).into_bytes();
        }
        self.finalized = true;
        if self.errored {
            return std::mem::take(&mut self.output).into_bytes();
        }

        for line in self.sse.flush() {
            let trimmed = line.trim();
            if let Some(data) = trimmed.strip_prefix("data:") {
                self.process_chunk(data.trim());
            }
        }

        self.ensure_started();
        self.close_text_block();

        let indexes: Vec<i64> = self.tool_blocks.iter().map(|block| block.index).collect();
        for index in indexes {
            self.emit(
                "content_block_stop",
                json!({ "type": "content_block_stop", "index": index }),
            );
        }

        let output_tokens = if self.usage.output > 0 {
            self.usage.output
        } else {
            (self.output_chars as f64 / 4.0).ceil() as i64
        };
        let input_tokens = if self.usage.input > 0 {
            self.usage.input
        } else {
            self.estimated_input_tokens
        };

        let mut delta_usage = Map::new();
        delta_usage.insert("output_tokens".into(), json!(output_tokens));
        if input_tokens > 0 {
            delta_usage.insert("input_tokens".into(), json!(input_tokens));
        }
        if self.usage.cached > 0 {
            delta_usage.insert("cache_read_input_tokens".into(), json!(self.usage.cached));
        }

        self.emit(
            "message_delta",
            json!({
                "type": "message_delta",
                "delta": {
                    "stop_reason": map_stop_reason(self.stop_reason.as_deref(), self.has_tool_use),
                    "stop_sequence": null,
                },
                "usage": Value::Object(delta_usage),
            }),
        );
        self.emit("message_stop", json!({ "type": "message_stop" }));

        std::mem::take(&mut self.output).into_bytes()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn as_text(bytes: Vec<u8>) -> String {
        String::from_utf8(bytes).unwrap()
    }

    #[test]
    fn anthropic_stream_becomes_openai_chunks() {
        let mut stream = AnthropicToOpenAiStream::new("fallback");
        let mut output = as_text(stream.push(
            b"event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"id\":\"msg_1\",\"model\":\"claude-x\",\"usage\":{\"input_tokens\":3}}}\n\nevent: content_block_start\ndata: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"text\",\"text\":\"\"}}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"hi\"}}\n\n",
        ));
        output.push_str(&as_text(stream.push(
            b"event: message_delta\ndata: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\"},\"usage\":{\"output_tokens\":2}}\n\nevent: message_stop\ndata: {\"type\":\"message_stop\"}\n\n",
        )));

        assert!(output.contains("\"id\":\"chatcmpl-1\""));
        assert!(output.contains("\"content\":\"hi\""));
        assert!(output.contains("\"finish_reason\":\"stop\""));
        assert!(output.contains("\"prompt_tokens\":3"));
        assert!(output.trim_end().ends_with("data: [DONE]"));
    }

    #[test]
    fn openai_stream_becomes_anthropic_events() {
        let mut stream = OpenAiToAnthropicStream::new("fallback", 11);
        let mut output = as_text(stream.push(
            b"data: {\"model\":\"gpt-x\",\"choices\":[{\"delta\":{\"role\":\"assistant\",\"content\":\"hi\"}}]}\n\ndata: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\"}],\"usage\":{\"prompt_tokens\":10,\"completion_tokens\":5}}\n\ndata: [DONE]\n\n",
        ));
        output.push_str(&as_text(stream.finish()));

        assert!(output.contains("event: message_start"));
        assert!(output.contains("\"model\":\"gpt-x\""));
        assert!(output.contains("event: content_block_start"));
        assert!(output.contains("\"text\":\"hi\""));
        assert!(output.contains("event: content_block_stop"));
        assert!(output.contains("event: message_delta"));
        assert!(output.contains("\"stop_reason\":\"end_turn\""));
        assert!(output.contains("event: message_stop"));
    }

    #[test]
    fn openai_stream_tool_calls_are_emitted() {
        let mut stream = OpenAiToAnthropicStream::new("fallback", 0);
        let mut output = as_text(stream.push(
            b"data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"call_1\",\"function\":{\"name\":\"search\",\"arguments\":\"{\\\"q\\\":\"}}]}}]}\n\n",
        ));
        output.push_str(&as_text(stream.push(
            b"data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"function\":{\"arguments\":\"x\\\"}\"}}]}}]}\n\n",
        )));
        output.push_str(&as_text(stream.finish()));

        assert!(output.contains("\"type\":\"tool_use\""));
        assert!(output.contains("\"partial_json\":\"{\\\"q\\\":\""));
        assert!(output.contains("\"partial_json\":\"x\\\"}\""));
    }
}
