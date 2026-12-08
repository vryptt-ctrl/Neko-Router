// Anthropic Messages response -> OpenAI Chat Completions response (JSON and SSE).

export function mapAnthropicStopReason(reason: any, hasToolUse: boolean): string {
  if (hasToolUse && reason !== "max_tokens") return "tool_calls";
  switch (reason) {
    case "max_tokens":
      return "length";
    case "tool_use":
      return "tool_calls";
    case "refusal":
    case "content_filter":
      return "content_filter";
    default:
      return "stop";
  }
}

export function buildOpenAIUsage(usage: any): any {
  const promptTokens = Number(usage?.input_tokens) || 0;
  const completionTokens = Number(usage?.output_tokens) || 0;
  const cachedTokens = Number(usage?.cache_read_input_tokens) || 0;

  const payload: any = {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: promptTokens + completionTokens,
  };
  if (cachedTokens > 0) {
    payload.prompt_tokens_details = { cached_tokens: cachedTokens };
  }
  return payload;
}

/**
 * Convert a non-streaming Anthropic Messages response to OpenAI Chat
 * Completions format.
 */
export function anthropicToOpenAIResponse(data: any, fallbackModel: string): any {
  const content = Array.isArray(data?.content) ? data.content : [];
  const textParts: string[] = [];
  const reasoningParts: string[] = [];
  const toolCalls: any[] = [];

  for (const block of content) {
    if (!block) continue;
    if (block.type === "text" && typeof block.text === "string") {
      textParts.push(block.text);
    } else if (block.type === "thinking" && typeof block.thinking === "string") {
      reasoningParts.push(block.thinking);
    } else if (block.type === "tool_use") {
      toolCalls.push({
        id: block.id || `call_${crypto.randomUUID().replace(/-/g, "")}`,
        type: "function",
        function: {
          name: block.name || "",
          arguments: JSON.stringify(block.input ?? {}),
        },
      });
    }
  }

  const text = textParts.join("");
  const reasoning = reasoningParts.join("");
  const message: any = { role: "assistant" };
  message.content = text.length > 0 ? text : toolCalls.length > 0 ? null : "";
  if (reasoning.length > 0) message.reasoning_content = reasoning;
  if (toolCalls.length > 0) message.tool_calls = toolCalls;

  return {
    id: data?.id
      ? String(data.id).replace(/^msg_/, "chatcmpl-")
      : `chatcmpl-${crypto.randomUUID().replace(/-/g, "")}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: data?.model || fallbackModel,
    choices: [
      {
        index: 0,
        message,
        finish_reason: mapAnthropicStopReason(data?.stop_reason, toolCalls.length > 0),
        logprobs: null,
      },
    ],
    usage: buildOpenAIUsage(data?.usage),
  };
}

/**
 * Serialize a completed Anthropic message into an OpenAI Chat Completions SSE
 * stream. Used when the client asked for a stream but the upstream answered
 * with a regular JSON payload.
 */
export function anthropicMessageToOpenAISSE(message: any): string {
  const textParts: string[] = [];
  const reasoningParts: string[] = [];
  const toolCalls: any[] = [];
  for (const block of Array.isArray(message?.content) ? message.content : []) {
    if (!block) continue;
    if (block.type === "text" && typeof block.text === "string") {
      textParts.push(block.text);
    } else if (block.type === "thinking" && typeof block.thinking === "string") {
      reasoningParts.push(block.thinking);
    } else if (block.type === "tool_use") {
      toolCalls.push({
        id: block.id || `call_${crypto.randomUUID().replace(/-/g, "")}`,
        type: "function",
        function: {
          name: block.name || "",
          arguments: JSON.stringify(block.input ?? {}),
        },
      });
    }
  }

  const id = message?.id
    ? String(message.id).replace(/^msg_/, "chatcmpl-")
    : `chatcmpl-${crypto.randomUUID().replace(/-/g, "")}`;
  const created = Math.floor(Date.now() / 1000);
  const model = message?.model || "";
  const chunks: string[] = [];
  const push = (delta: any, finishReason: any, usage?: any) => {
    const payload: any = {
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta, finish_reason: finishReason }],
    };
    if (usage) payload.usage = usage;
    chunks.push(`data: ${JSON.stringify(payload)}\n\n`);
  };

  push({ role: "assistant" }, null);
  const reasoning = reasoningParts.join("");
  if (reasoning.length > 0) push({ reasoning_content: reasoning }, null);
  const text = textParts.join("");
  if (text.length > 0) push({ content: text }, null);
  toolCalls.forEach((call, index) => {
    push(
      {
        tool_calls: [
          {
            index,
            id: call.id,
            type: "function",
            function: {
              name: call.function.name,
              arguments: call.function.arguments,
            },
          },
        ],
      },
      null,
    );
  });
  push(
    {},
    mapAnthropicStopReason(message?.stop_reason, toolCalls.length > 0),
    buildOpenAIUsage(message?.usage),
  );
  chunks.push("data: [DONE]\n\n");

  return chunks.join("");
}

/**
 * Convert an Anthropic Messages SSE stream into an OpenAI Chat Completions
 * SSE stream, including streaming tool calls.
 */
