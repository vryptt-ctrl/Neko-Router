// OpenAI Chat Completions response -> Anthropic Messages response (JSON and SSE).

import { parseToolInput } from "./shared";

export function mapStopReason(reason: string | null | undefined, hasToolUse: boolean): string {
  switch (reason) {
    case "length":
      return "max_tokens";
    case "tool_calls":
    case "function_call":
      return "tool_use";
    case "content_filter":
      return "end_turn";
    case "stop":
      return hasToolUse ? "tool_use" : "end_turn";
    default:
      return hasToolUse ? "tool_use" : "end_turn";
  }
}

function usageFromOpenAI(usage: any): any {
  const inputTokens = Number(usage?.prompt_tokens) || 0;
  const outputTokens = Number(usage?.completion_tokens) || 0;
  const cachedTokens = Number(usage?.prompt_tokens_details?.cached_tokens) || 0;
  const result: any = {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
  };
  if (cachedTokens > 0) result.cache_read_input_tokens = cachedTokens;
  return result;
}

/**
 * Convert a non-streaming OpenAI Chat Completions response to Anthropic format.
 */
export function openAIToAnthropic(data: any, fallbackModel: string): any {
  const choice = Array.isArray(data?.choices) ? data.choices[0] : null;
  const message = choice?.message || {};
  const content: any[] = [];

  if (typeof message.content === "string" && message.content.length > 0) {
    content.push({ type: "text", text: message.content });
  } else if (Array.isArray(message.content)) {
    const text = message.content
      .map((part: any) => {
        if (typeof part === "string") return part;
        if (typeof part?.text === "string") return part.text;
        return "";
      })
      .join("");
    if (text.length > 0) content.push({ type: "text", text });
  }

  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  for (const call of toolCalls) {
    content.push({
      type: "tool_use",
      id: call?.id || `toolu_${crypto.randomUUID().replace(/-/g, "")}`,
      name: call?.function?.name || "",
      input: parseToolInput(call?.function?.arguments),
    });
  }

  if (message.function_call) {
    content.push({
      type: "tool_use",
      id: `toolu_${crypto.randomUUID().replace(/-/g, "")}`,
      name: message.function_call.name || "",
      input: parseToolInput(message.function_call.arguments),
    });
  }

  if (
    !content.some((block) => block.type === "text") &&
    typeof message.refusal === "string" &&
    message.refusal.length > 0
  ) {
    content.push({ type: "text", text: message.refusal });
  }

  const hasToolUse = content.some((block) => block.type === "tool_use");

  return {
    id: data?.id
      ? `msg_${String(data.id).replace(/^chatcmpl-/, "")}`
      : `msg_${crypto.randomUUID().replace(/-/g, "")}`,
    type: "message",
    role: "assistant",
    model: data?.model || fallbackModel,
    content,
    stop_reason: mapStopReason(choice?.finish_reason, hasToolUse),
    stop_sequence: null,
    usage: usageFromOpenAI(data?.usage),
  };
}

/**
 * Serialize a completed Anthropic message into the equivalent SSE event
 * sequence. Used when the client asked for a stream but the upstream answered
 * with a regular JSON payload.
 */
export function anthropicMessageToSSE(message: any): string {
  const event = (type: string, data: any) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;

  const usage = message?.usage || {};
  const parts: string[] = [];

  parts.push(
    event("message_start", {
      type: "message_start",
      message: {
        ...message,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: {
          input_tokens: usage.input_tokens || 0,
          output_tokens: 0,
        },
      },
    }),
  );

  const content = Array.isArray(message?.content) ? message.content : [];
  content.forEach((block: any, index: number) => {
    if (block?.type === "text") {
      parts.push(
        event("content_block_start", {
          type: "content_block_start",
          index,
          content_block: { type: "text", text: "" },
        }),
      );
      if (typeof block.text === "string" && block.text.length > 0) {
        parts.push(
          event("content_block_delta", {
            type: "content_block_delta",
            index,
            delta: { type: "text_delta", text: block.text },
          }),
        );
      }
      parts.push(event("content_block_stop", { type: "content_block_stop", index }));
    } else if (block?.type === "tool_use") {
      parts.push(
        event("content_block_start", {
          type: "content_block_start",
          index,
          content_block: {
            type: "tool_use",
            id: block.id,
            name: block.name,
            input: {},
          },
        }),
      );
      parts.push(
        event("content_block_delta", {
          type: "content_block_delta",
          index,
          delta: {
            type: "input_json_delta",
            partial_json: JSON.stringify(block.input ?? {}),
          },
        }),
      );
      parts.push(event("content_block_stop", { type: "content_block_stop", index }));
    }
  });

  const deltaUsage: any = { output_tokens: usage.output_tokens || 0 };
  if (usage.input_tokens) deltaUsage.input_tokens = usage.input_tokens;
  if (usage.cache_read_input_tokens) {
    deltaUsage.cache_read_input_tokens = usage.cache_read_input_tokens;
  }

  parts.push(
    event("message_delta", {
      type: "message_delta",
      delta: {
        stop_reason: message?.stop_reason || "end_turn",
        stop_sequence: null,
      },
      usage: deltaUsage,
    }),
  );
  parts.push(event("message_stop", { type: "message_stop" }));

  return parts.join("");
}

/**
 * Estimate input tokens for the initial `message_start` event. OpenAI only
 * reports real usage at the end of a stream, but Anthropic clients expect
 * `input_tokens` when the message starts.
 */
