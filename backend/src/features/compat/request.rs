//! Request translation in both directions:
//! Anthropic Messages -> OpenAI Chat Completions and the inverse.

use base64::Engine;
use serde_json::{json, Map, Value};

use crate::features::compat::shared::parse_tool_input;
use crate::features::providers::service::js_truthy;
use crate::platform::util::js_string;

fn random_id(prefix: &str) -> String {
    format!("{prefix}_{}", uuid::Uuid::new_v4().simple())
}

fn as_object(value: &Value) -> Map<String, Value> {
    value.as_object().cloned().unwrap_or_default()
}

fn first_non_empty<'a>(values: impl IntoIterator<Item = Option<&'a str>>) -> Option<&'a str> {
    values.into_iter().flatten().find(|value| !value.is_empty())
}

fn push_message(converted: &mut Map<String, Value>, message: Value) {
    converted
        .get_mut("messages")
        .and_then(Value::as_array_mut)
        .expect("messages array is always initialized")
        .push(message);
}

// ---------------------------------------------------------------------------
// Anthropic -> OpenAI
// ---------------------------------------------------------------------------

fn as_blocks(content: &Value) -> Vec<Value> {
    match content {
        Value::String(text) => vec![json!({ "type": "text", "text": text })],
        Value::Array(items) => items.clone(),
        Value::Null => Vec::new(),
        other => vec![json!({ "type": "text", "text": js_string(other) })],
    }
}

fn block_text_to_plain(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(items) => items
            .iter()
            .map(|block| match block {
                Value::String(text) => text.clone(),
                other => other
                    .get("text")
                    .and_then(Value::as_str)
                    .map(str::to_string)
                    .or_else(|| {
                        other
                            .get("content")
                            .and_then(Value::as_str)
                            .map(str::to_string)
                    })
                    .unwrap_or_default(),
            })
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join("\n"),
        Value::Null => String::new(),
        Value::Object(_) => serde_json::to_string(content).unwrap_or_default(),
        other => js_string(other),
    }
}

fn tool_result_text(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(items) => items
            .iter()
            .map(|block| match block {
                Value::String(text) => text.clone(),
                other => other
                    .get("text")
                    .and_then(Value::as_str)
                    .map(str::to_string)
                    .unwrap_or_else(|| serde_json::to_string(other).unwrap_or_default()),
            })
            .collect::<Vec<_>>()
            .join("\n"),
        Value::Null => String::new(),
        Value::Object(_) => serde_json::to_string(content).unwrap_or_default(),
        other => js_string(other),
    }
}

fn image_block_to_openai(block: &Value) -> Option<Value> {
    let source = block.get("source")?;
    match source.get("type").and_then(Value::as_str) {
        Some("base64") => {
            let data = source.get("data").and_then(Value::as_str)?;
            let media_type = source
                .get("media_type")
                .and_then(Value::as_str)
                .filter(|value| !value.is_empty())
                .unwrap_or("image/png");
            Some(json!({
                "type": "image_url",
                "image_url": { "url": format!("data:{media_type};base64,{data}") },
            }))
        }
        Some("url") => {
            let url = source.get("url").and_then(Value::as_str)?;
            Some(json!({ "type": "image_url", "image_url": { "url": url } }))
        }
        _ => None,
    }
}

fn decode_base64_text(data: &str) -> Option<String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .ok()?;
    Some(String::from_utf8_lossy(&bytes).to_string())
}

fn document_block_to_openai(block: &Value) -> Option<Value> {
    let source = block.get("source")?;
    let filename = first_non_empty([
        block.get("title").and_then(Value::as_str),
        block.get("filename").and_then(Value::as_str),
    ])
    .unwrap_or("document");

    match source.get("type").and_then(Value::as_str) {
        Some("text") => {
            let data = source.get("data").and_then(Value::as_str)?;
            Some(json!({ "type": "text", "text": data }))
        }
        Some("content") => {
            let text = block_text_to_plain(source.get("content").unwrap_or(&Value::Null));
            if text.is_empty() {
                None
            } else {
                Some(json!({ "type": "text", "text": text }))
            }
        }
        Some("base64") => {
            let data = source.get("data").and_then(Value::as_str)?;
            let media_type = source
                .get("media_type")
                .and_then(Value::as_str)
                .filter(|value| !value.is_empty())
                .unwrap_or("application/pdf");

            if media_type.starts_with("text/")
                || media_type == "application/json"
                || media_type == "application/xml"
            {
                if let Some(text) = decode_base64_text(data) {
                    return Some(json!({ "type": "text", "text": text }));
                }
            }

            Some(json!({
                "type": "file",
                "file": {
                    "filename": filename,
                    "file_data": format!("data:{media_type};base64,{data}"),
                },
            }))
        }
        Some("url") => {
            let url = source.get("url").and_then(Value::as_str)?;
            Some(json!({ "type": "file", "file": { "filename": filename, "file_url": url } }))
        }
        Some("file") => {
            let file_id = source.get("file_id").and_then(Value::as_str)?;
            Some(json!({ "type": "file", "file": { "filename": filename, "file_id": file_id } }))
        }
        _ => None,
    }
}

fn convert_tools(tools: &Value) -> Option<Vec<Value>> {
    let tools = tools.as_array()?;
    if tools.is_empty() {
        return None;
    }

    let converted: Vec<Value> = tools
        .iter()
        .filter_map(|tool| {
            let name = tool
                .get("name")
                .and_then(Value::as_str)
                .filter(|name| !name.is_empty())?;
            let description = tool
                .get("description")
                .and_then(Value::as_str)
                .unwrap_or("");
            let parameters = tool
                .get("input_schema")
                .cloned()
                .unwrap_or_else(|| json!({ "type": "object", "properties": {} }));
            Some(json!({
                "type": "function",
                "function": {
                    "name": name,
                    "description": description,
                    "parameters": parameters,
                },
            }))
        })
        .collect();

    if converted.is_empty() {
        None
    } else {
        Some(converted)
    }
}

fn convert_tool_choice(choice: &Value) -> Option<Value> {
    if !js_truthy(choice) {
        return None;
    }
    if let Value::String(value) = choice {
        return Some(json!(value));
    }
    let Some(object) = choice.as_object() else {
        return Some(json!("auto"));
    };

    match object.get("type").and_then(Value::as_str).unwrap_or("") {
        "auto" => Some(json!("auto")),
        "any" => Some(json!("required")),
        "none" => Some(json!("none")),
        "tool" => match object.get("name").filter(|value| js_truthy(value)) {
            Some(name) => Some(json!({ "type": "function", "function": { "name": name } })),
            None => Some(json!("auto")),
        },
        _ => Some(json!("auto")),
    }
}

fn insert_number(map: &mut Map<String, Value>, key: &str, value: &Value) {
    if let Some(number) = value.as_i64() {
        map.insert(key.to_string(), json!(number));
    } else if let Some(number) = value.as_f64() {
        map.insert(key.to_string(), json!(number));
    }
}

pub fn anthropic_to_openai(body: &Value) -> Value {
    let source = as_object(body);
    let mut converted = Map::new();
    converted.insert("messages".to_string(), json!([]));

    if let Some(model) = source
        .get("model")
        .and_then(Value::as_str)
        .filter(|model| !model.is_empty())
    {
        converted.insert("model".to_string(), json!(model));
    }

    let system_text = block_text_to_plain(source.get("system").unwrap_or(&Value::Null));
    if !system_text.trim().is_empty() {
        push_message(
            &mut converted,
            json!({ "role": "system", "content": system_text }),
        );
    }

    let messages = source
        .get("messages")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    for message in messages {
        if !js_truthy(&message) {
            continue;
        }
        let role = message.get("role").and_then(Value::as_str).unwrap_or("");
        let content = message.get("content").unwrap_or(&Value::Null);

        if role == "assistant" {
            let mut text_parts: Vec<String> = Vec::new();
            let mut tool_calls: Vec<Value> = Vec::new();

            for block in as_blocks(content) {
                if !js_truthy(&block) {
                    continue;
                }
                if block.get("type").and_then(Value::as_str) == Some("tool_use") {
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
                } else if let Some(text) = block.get("text").and_then(Value::as_str) {
                    text_parts.push(text.to_string());
                }
            }

            let text = text_parts.join("");
            let mut assistant = Map::new();
            assistant.insert("role".to_string(), json!("assistant"));
            assistant.insert(
                "content".to_string(),
                if text.is_empty() {
                    Value::Null
                } else {
                    json!(text)
                },
            );
            if !tool_calls.is_empty() {
                assistant.insert("tool_calls".to_string(), json!(tool_calls));
            }
            if assistant
                .get("content")
                .map(Value::is_null)
                .unwrap_or(false)
                && tool_calls.is_empty()
            {
                assistant.insert("content".to_string(), json!(""));
            }
            push_message(&mut converted, Value::Object(assistant));
            continue;
        }

        if role == "user" {
            let mut tool_messages: Vec<Value> = Vec::new();
            let mut text_parts: Vec<String> = Vec::new();
            let mut user_parts: Vec<Value> = Vec::new();

            for block in as_blocks(content) {
                if !js_truthy(&block) {
                    continue;
                }
                match block.get("type").and_then(Value::as_str) {
                    Some("tool_result") => {
                        let tool_call_id = block
                            .get("tool_use_id")
                            .and_then(Value::as_str)
                            .filter(|value| !value.is_empty())
                            .unwrap_or("call_default");
                        tool_messages.push(json!({
                            "role": "tool",
                            "tool_call_id": tool_call_id,
                            "content": tool_result_text(block.get("content").unwrap_or(&Value::Null)),
                        }));
                    }
                    Some("image") => {
                        if let Some(part) = image_block_to_openai(&block) {
                            user_parts.push(part);
                        }
                    }
                    Some("document") => {
                        if let Some(part) = document_block_to_openai(&block) {
                            user_parts.push(part);
                        }
                    }
                    _ => {
                        if let Some(text) = block.get("text").and_then(Value::as_str) {
                            text_parts.push(text.to_string());
                        }
                    }
                }
            }

            for message in tool_messages {
                push_message(&mut converted, message);
            }

            let text = text_parts.join("");
            if !user_parts.is_empty() {
                let mut parts: Vec<Value> = Vec::new();
                if !text.is_empty() {
                    parts.push(json!({ "type": "text", "text": text }));
                }
                parts.extend(user_parts);
                if !parts.is_empty() {
                    push_message(&mut converted, json!({ "role": "user", "content": parts }));
                }
            } else if !text.is_empty() {
                push_message(&mut converted, json!({ "role": "user", "content": text }));
            }
            continue;
        }

        if role == "system" || role == "tool" {
            push_message(
                &mut converted,
                json!({ "role": role, "content": block_text_to_plain(content) }),
            );
        }
    }

    if let Some(tools) = convert_tools(source.get("tools").unwrap_or(&Value::Null)) {
        converted.insert("tools".to_string(), json!(tools));
    }
    if let Some(choice) = convert_tool_choice(source.get("tool_choice").unwrap_or(&Value::Null)) {
        converted.insert("tool_choice".to_string(), choice);
    }
    if source
        .get("tool_choice")
        .and_then(|choice| choice.get("disable_parallel_tool_use"))
        == Some(&json!(true))
    {
        converted.insert("parallel_tool_calls".to_string(), json!(false));
    }

    for key in ["max_tokens", "temperature", "top_p", "top_k"] {
        if let Some(value) = source.get(key) {
            insert_number(&mut converted, key, value);
        }
    }
    if let Some(stop) = source
        .get("stop_sequences")
        .and_then(Value::as_array)
        .filter(|items| !items.is_empty())
    {
        converted.insert("stop".to_string(), json!(stop));
    }
    if let Some(stream) = source.get("stream").and_then(Value::as_bool) {
        converted.insert("stream".to_string(), json!(stream));
    }
    if let Some(tier) = source.get("service_tier").and_then(Value::as_str) {
        converted.insert(
            "service_tier".to_string(),
            json!(if tier == "standard_only" {
                "default"
            } else {
                tier
            }),
        );
    }

    if let Some(thinking) = source.get("thinking") {
        if thinking.get("type").and_then(Value::as_str) == Some("enabled") {
            let model_name = source
                .get("model")
                .map(js_string)
                .unwrap_or_default()
                .to_lowercase();
            let reasoning_capable = [
                "o1", "o3", "o4", "gpt-5", "deepseek", "reason", "thinking", "qwq", "r1",
            ]
            .iter()
            .any(|needle| model_name.contains(needle));
            if reasoning_capable {
                let budget = thinking
                    .get("budget_tokens")
                    .and_then(Value::as_f64)
                    .unwrap_or(0.0);
                converted.insert(
                    "reasoning_effort".to_string(),
                    json!(if budget >= 8192.0 {
                        "high"
                    } else if budget >= 4096.0 {
                        "medium"
                    } else {
                        "low"
                    }),
                );
            }
        }
    }

    if let Some(user_id) = source
        .get("metadata")
        .and_then(|metadata| metadata.get("user_id"))
        .and_then(Value::as_str)
    {
        converted.insert("user".to_string(), json!(user_id));
    }

    if converted.get("stream").map(js_truthy).unwrap_or(false) {
        converted.insert(
            "stream_options".to_string(),
            json!({ "include_usage": true }),
        );
    }

    Value::Object(converted)
}

// ---------------------------------------------------------------------------
// OpenAI -> Anthropic
// ---------------------------------------------------------------------------

fn openai_content_to_text(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(items) => items
            .iter()
            .map(|part| match part {
                Value::String(text) => text.clone(),
                other => other
                    .get("text")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
            })
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join("\n"),
        Value::Null => String::new(),
        Value::Object(_) => serde_json::to_string(content).unwrap_or_default(),
        other => js_string(other),
    }
}

fn split_data_url(url: &str) -> Option<(String, String)> {
    let rest = url.strip_prefix("data:")?;
    let (media_type, data) = rest.split_once(";base64,")?;
    Some((media_type.to_string(), data.to_string()))
}

fn openai_image_part_to_anthropic(part: &Value) -> Option<Value> {
    let url = part
        .get("image_url")
        .and_then(|image| image.get("url"))
        .or_else(|| part.get("image_url"))?;
    let url = url.as_str()?;
    if url.is_empty() {
        return None;
    }

    if let Some((media_type, data)) = split_data_url(url) {
        return Some(json!({
            "type": "image",
            "source": { "type": "base64", "media_type": media_type, "data": data },
        }));
    }
    Some(json!({ "type": "image", "source": { "type": "url", "url": url } }))
}

fn openai_file_part_to_anthropic(part: &Value) -> Option<Value> {
    let file = part.get("file").unwrap_or(part);
    if !js_truthy(file) {
        return None;
    }

    let title = first_non_empty([
        file.get("filename").and_then(Value::as_str),
        part.get("filename").and_then(Value::as_str),
    ])
    .unwrap_or("document");

    let file_data = file
        .get("file_data")
        .or_else(|| file.get("data"))
        .or_else(|| file.get("file_url"));

    if let Some(file_data) = file_data.and_then(Value::as_str).filter(|v| !v.is_empty()) {
        if let Some((media_type, data)) = split_data_url(file_data) {
            return Some(json!({
                "type": "document",
                "source": { "type": "base64", "media_type": media_type, "data": data },
                "title": title,
            }));
        }
        if file_data.to_lowercase().starts_with("http://")
            || file_data.to_lowercase().starts_with("https://")
        {
            return Some(json!({
                "type": "document",
                "source": { "type": "url", "url": file_data },
                "title": title,
            }));
        }
        return Some(json!({
            "type": "document",
            "source": { "type": "text", "media_type": "text/plain", "data": file_data },
            "title": title,
        }));
    }

    if let Some(text) = file.get("text").and_then(Value::as_str) {
        return Some(json!({
            "type": "document",
            "source": { "type": "text", "media_type": "text/plain", "data": text },
            "title": title,
        }));
    }

    if let Some(file_id) = file.get("file_id").and_then(Value::as_str) {
        return Some(json!({
            "type": "document",
            "source": { "type": "file", "file_id": file_id },
            "title": title,
        }));
    }

    part.get("text")
        .and_then(Value::as_str)
        .map(|text| json!({ "type": "text", "text": text }))
}

fn openai_content_to_anthropic_blocks(content: &Value) -> Vec<Value> {
    match content {
        Value::String(text) => {
            if text.is_empty() {
                Vec::new()
            } else {
                vec![json!({ "type": "text", "text": text })]
            }
        }
        Value::Array(parts) => {
            let mut blocks = Vec::new();
            for part in parts {
                match part {
                    Value::String(text) => {
                        if !text.is_empty() {
                            blocks.push(json!({ "type": "text", "text": text }));
                        }
                    }
                    Value::Null | Value::Bool(false) => {}
                    other => {
                        match other.get("type").and_then(Value::as_str) {
                            Some("image_url") | Some("input_image") => {
                                if let Some(image) = openai_image_part_to_anthropic(other) {
                                    blocks.push(image);
                                }
                                continue;
                            }
                            Some("file") | Some("input_file") => {
                                if let Some(document) = openai_file_part_to_anthropic(other) {
                                    blocks.push(document);
                                }
                                continue;
                            }
                            _ => {}
                        }
                        if let Some(text) = other.get("text").and_then(Value::as_str) {
                            if !text.is_empty() {
                                blocks.push(json!({ "type": "text", "text": text }));
                            }
                        }
                    }
                }
            }
            blocks
        }
        Value::Null => Vec::new(),
        other => {
            let text = openai_content_to_text(other);
            if text.is_empty() {
                Vec::new()
            } else {
                vec![json!({ "type": "text", "text": text })]
            }
        }
    }
}

pub fn openai_to_anthropic_request(body: &Value) -> Value {
    let source = as_object(body);
    let mut result = Map::new();
    result.insert("messages".to_string(), json!([]));

    if let Some(model) = source
        .get("model")
        .and_then(Value::as_str)
        .filter(|model| !model.is_empty())
    {
        result.insert("model".to_string(), json!(model));
    }

    let mut system_parts: Vec<String> = Vec::new();
    let messages = source
        .get("messages")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    for message in messages {
        if !js_truthy(&message) {
            continue;
        }
        let role = message.get("role").and_then(Value::as_str).unwrap_or("");
        let content = message.get("content").unwrap_or(&Value::Null);

        if role == "system" || role == "developer" {
            let text = openai_content_to_text(content);
            if !text.is_empty() {
                system_parts.push(text);
            }
            continue;
        }

        if role == "assistant" {
            let mut blocks: Vec<Value> = Vec::new();
            let text = openai_content_to_text(content);
            if !text.is_empty() {
                blocks.push(json!({ "type": "text", "text": text }));
            }

            if let Some(calls) = message.get("tool_calls").and_then(Value::as_array) {
                for call in calls {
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
                    let input = parse_tool_input(
                        call.pointer("/function/arguments").unwrap_or(&Value::Null),
                    );
                    blocks.push(json!({
                        "type": "tool_use", "id": id, "name": name, "input": input,
                    }));
                }
            }

            if let Some(function_call) = message.get("function_call") {
                let name = function_call
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let input =
                    parse_tool_input(function_call.get("arguments").unwrap_or(&Value::Null));
                blocks.push(json!({
                    "type": "tool_use", "id": random_id("toolu"), "name": name, "input": input,
                }));
            }

            if blocks.is_empty() {
                blocks.push(json!({ "type": "text", "text": "" }));
            }
            push_message(
                &mut result,
                json!({ "role": "assistant", "content": blocks }),
            );
            continue;
        }

        if role == "tool" {
            let tool_use_id = first_non_empty([
                message.get("tool_call_id").and_then(Value::as_str),
                message.get("name").and_then(Value::as_str),
            ])
            .unwrap_or("call_default");
            let block = json!({
                "type": "tool_result",
                "tool_use_id": tool_use_id,
                "content": openai_content_to_text(content),
            });

            let previous_is_tool_user = result
                .get("messages")
                .and_then(Value::as_array)
                .and_then(|messages| messages.last())
                .map(|previous| {
                    previous.get("role").and_then(Value::as_str) == Some("user")
                        && previous
                            .get("content")
                            .and_then(Value::as_array)
                            .map(|content| {
                                content.iter().any(|candidate| {
                                    candidate.get("type").and_then(Value::as_str)
                                        == Some("tool_result")
                                })
                            })
                            .unwrap_or(false)
                })
                .unwrap_or(false);

            if previous_is_tool_user {
                if let Some(last) = result
                    .get_mut("messages")
                    .and_then(Value::as_array_mut)
                    .and_then(|messages| messages.last_mut())
                {
                    if let Some(content) = last.get_mut("content").and_then(Value::as_array_mut) {
                        content.push(block);
                    }
                }
            } else {
                push_message(&mut result, json!({ "role": "user", "content": [block] }));
            }
            continue;
        }

        let blocks = openai_content_to_anthropic_blocks(content);
        push_message(
            &mut result,
            json!({
                "role": "user",
                "content": if blocks.is_empty() {
                    vec![json!({ "type": "text", "text": "" })]
                } else {
                    blocks
                },
            }),
        );
    }

    if let Some(response_format) = source.get("response_format").filter(|v| v.is_object()) {
        match response_format.get("type").and_then(Value::as_str) {
            Some("json_object") => system_parts.push(
                "Respond with a valid JSON object only. Do not include markdown fences or any explanatory text."
                    .to_string(),
            ),
            Some("json_schema") => {
                let schema = response_format.get("json_schema").unwrap_or(&Value::Null);
                let schema_name = schema
                    .get("name")
                    .and_then(Value::as_str)
                    .filter(|value| !value.is_empty())
                    .unwrap_or("response");
                let schema_body = schema.get("schema").unwrap_or(schema);
                system_parts.push(format!(
                    "Respond with a valid JSON object matching the following schema ({schema_name}). Do not include markdown fences or any explanatory text.\n{}",
                    serde_json::to_string(schema_body).unwrap_or_default()
                ));
            }
            _ => {}
        }
    }

    let enable_prompt_caching = result
        .get("model")
        .map(js_string)
        .unwrap_or_default()
        .to_lowercase()
        .contains("claude");

    if !system_parts.is_empty() {
        let mut block = Map::new();
        block.insert("type".to_string(), json!("text"));
        block.insert("text".to_string(), json!(system_parts.join("\n\n")));
        if enable_prompt_caching {
            block.insert("cache_control".to_string(), json!({ "type": "ephemeral" }));
        }
        result.insert("system".to_string(), json!([Value::Object(block)]));
    }

    if let Some(source_tools) = source.get("tools").and_then(Value::as_array) {
        if !source_tools.is_empty() {
            let mut tools: Vec<Value> = source_tools
                .iter()
                .filter_map(|tool| {
                    if tool.get("type").and_then(Value::as_str) != Some("function") {
                        return None;
                    }
                    let function = tool.get("function")?;
                    let name = function.get("name").and_then(Value::as_str)?;
                    Some(json!({
                        "name": name,
                        "description": function.get("description").and_then(Value::as_str).unwrap_or(""),
                        "input_schema": function.get("parameters").cloned()
                            .unwrap_or_else(|| json!({ "type": "object", "properties": {} })),
                    }))
                })
                .collect();

            if !tools.is_empty() {
                if enable_prompt_caching {
                    if let Some(last) = tools.last_mut() {
                        if let Some(object) = last.as_object_mut() {
                            object.insert(
                                "cache_control".to_string(),
                                json!({ "type": "ephemeral" }),
                            );
                        }
                    }
                }
                result.insert("tools".to_string(), json!(tools));
            }
        }
    }

    if enable_prompt_caching {
        if let Some(last_block) = result
            .get_mut("messages")
            .and_then(Value::as_array_mut)
            .and_then(|messages| messages.last_mut())
            .and_then(|message| message.get_mut("content"))
            .and_then(Value::as_array_mut)
            .and_then(|content| content.last_mut())
        {
            if let Some(object) = last_block.as_object_mut() {
                object.insert("cache_control".to_string(), json!({ "type": "ephemeral" }));
            }
        }
    }

    if let Some(tool_choice) = source.get("tool_choice") {
        if !tool_choice.is_null() {
            match tool_choice {
                Value::String(value) if value == "auto" => {
                    result.insert("tool_choice".to_string(), json!({ "type": "auto" }));
                }
                Value::String(value) if value == "required" => {
                    result.insert("tool_choice".to_string(), json!({ "type": "any" }));
                }
                Value::String(value) if value == "none" => {
                    result.remove("tools");
                }
                Value::Object(object)
                    if object.get("type").and_then(Value::as_str) == Some("function")
                        && tool_choice
                            .pointer("/function/name")
                            .and_then(Value::as_str)
                            .is_some() =>
                {
                    let name = tool_choice
                        .pointer("/function/name")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    result.insert(
                        "tool_choice".to_string(),
                        json!({ "type": "tool", "name": name }),
                    );
                }
                _ => {}
            }
        }
    }

    if source.get("parallel_tool_calls") == Some(&json!(false)) {
        let has_tools = result
            .get("tools")
            .and_then(Value::as_array)
            .map(|tools| !tools.is_empty())
            .unwrap_or(false);
        if has_tools {
            if !result.contains_key("tool_choice") {
                result.insert("tool_choice".to_string(), json!({ "type": "auto" }));
            }
            if let Some(choice) = result
                .get_mut("tool_choice")
                .filter(|value| value.is_object())
            {
                if let Some(object) = choice.as_object_mut() {
                    object.insert("disable_parallel_tool_use".to_string(), json!(true));
                }
            }
        }
    }

    let max_tokens = source
        .get("max_completion_tokens")
        .filter(|value| !value.is_null())
        .or_else(|| source.get("max_tokens").filter(|value| !value.is_null()));
    match max_tokens {
        Some(value) if value.is_number() => {
            insert_number(&mut result, "max_tokens", value);
        }
        _ => {
            result.insert("max_tokens".to_string(), json!(4096));
        }
    }

    for key in ["temperature", "top_p", "top_k"] {
        if let Some(value) = source.get(key).filter(|value| value.is_number()) {
            insert_number(&mut result, key, value);
        }
    }

    let effort = source
        .get("reasoning_effort")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_lowercase();
    let desired_budget = match effort.as_str() {
        "minimal" => Some(1024),
        "low" => Some(2048),
        "medium" => Some(4096),
        "high" => Some(8192),
        "xhigh" => Some(16384),
        _ => None,
    };
    if let Some(desired) = desired_budget {
        let max_tokens = result
            .get("max_tokens")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        if max_tokens > 1536 {
            let budget = desired.min(max_tokens - 1024);
            if budget >= 1024 {
                result.insert(
                    "thinking".to_string(),
                    json!({ "type": "enabled", "budget_tokens": budget }),
                );
                result.remove("temperature");
                result.remove("top_p");
            }
        }
    }

    if let Some(stop) = source.get("stop") {
        match stop {
            Value::String(value) => {
                result.insert("stop_sequences".to_string(), json!([value]));
            }
            Value::Array(values) => {
                result.insert("stop_sequences".to_string(), json!(values));
            }
            _ => {}
        }
    }

    if let Some(stream) = source.get("stream").and_then(Value::as_bool) {
        result.insert("stream".to_string(), json!(stream));
    }
    if let Some(tier) = source.get("service_tier").and_then(Value::as_str) {
        result.insert(
            "service_tier".to_string(),
            json!(if tier == "default" || tier == "flex" {
                "standard_only"
            } else {
                "auto"
            }),
        );
    }
    if let Some(user) = source
        .get("user")
        .and_then(Value::as_str)
        .filter(|v| !v.is_empty())
    {
        result.insert("metadata".to_string(), json!({ "user_id": user }));
    }

    Value::Object(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn anthropic_request_maps_messages_and_tools() {
        let body = json!({
            "model": "claude-x",
            "max_tokens": 128,
            "system": "be nice",
            "messages": [
                { "role": "user", "content": [{ "type": "text", "text": "hello" }] },
                { "role": "assistant", "content": [
                    { "type": "tool_use", "id": "tu_1", "name": "search", "input": { "q": "x" } }
                ] },
                { "role": "user", "content": [
                    { "type": "tool_result", "tool_use_id": "tu_1", "content": "done" }
                ] }
            ],
            "tools": [{ "name": "search", "input_schema": { "type": "object" } }],
            "tool_choice": { "type": "any" },
            "stream": true
        });

        let converted = anthropic_to_openai(&body);
        assert_eq!(converted["model"], "claude-x");
        assert_eq!(converted["max_tokens"], 128);
        assert_eq!(converted["messages"][0]["role"], "system");
        assert_eq!(converted["messages"][1]["role"], "user");
        assert_eq!(converted["messages"][2]["tool_calls"][0]["id"], "tu_1");
        assert_eq!(converted["messages"][2]["content"], Value::Null);
        assert_eq!(converted["messages"][3]["role"], "tool");
        assert_eq!(converted["tools"][0]["function"]["name"], "search");
        assert_eq!(converted["tool_choice"], "required");
        assert_eq!(converted["stream_options"]["include_usage"], true);
    }

    #[test]
    fn openai_request_maps_messages_and_merges_tool_results() {
        let body = json!({
            "model": "gpt-x",
            "messages": [
                { "role": "system", "content": "be nice" },
                { "role": "user", "content": "hello" },
                { "role": "assistant", "tool_calls": [
                    { "id": "call_1", "type": "function",
                      "function": { "name": "search", "arguments": "{\"q\":\"x\"}" } }
                ] },
                { "role": "tool", "tool_call_id": "call_1", "content": "result one" },
                { "role": "tool", "tool_call_id": "call_2", "content": "result two" }
            ],
            "max_tokens": 256,
            "tool_choice": "required"
        });

        let converted = openai_to_anthropic_request(&body);
        assert_eq!(converted["model"], "gpt-x");
        assert_eq!(converted["max_tokens"], 256);
        assert_eq!(converted["system"][0]["text"], "be nice");
        assert_eq!(converted["messages"][1]["content"][0]["type"], "tool_use");
        assert_eq!(
            converted["messages"][2]["content"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
        assert_eq!(converted["tool_choice"]["type"], "any");
    }

    #[test]
    fn openai_request_defaults_max_tokens() {
        let converted = openai_to_anthropic_request(&json!({ "messages": [] }));
        assert_eq!(converted["max_tokens"], 4096);
    }
}
