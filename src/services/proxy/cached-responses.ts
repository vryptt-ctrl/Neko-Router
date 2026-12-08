// Replays an exact-cached upstream response to the client (JSON or SSE),
// recording telemetry and charging the client key quota.

import { incrementClientKeyTokens } from "../auth";
import { recordTelemetry } from "../telemetry";

export interface CachedResponsePayload {
  responseJson: any;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

interface CachedResponseContext {
  model: string;
  upstreamKeyId: string;
  clientKey: { id: string; name: string } | null;
  isStream: boolean;
  startTime: number;
  finishActive: () => void;
}

const HIT_HEADERS = { "X-Cache-Status": "HIT" } as const;

export function serveOpenAICachedResponse(
  cached: CachedResponsePayload,
  ctx: CachedResponseContext,
): Response {
  ctx.finishActive();
  const durationMs = Math.max(1, Math.round(performance.now() - ctx.startTime));

  recordTelemetry({
    clientKeyId: ctx.clientKey?.id,
    clientKeyName: ctx.clientKey?.name,
    upstreamKeyId: ctx.upstreamKeyId,
    provider: "openai",
    endpoint: "/v1/chat/completions",
    model: ctx.model,
    promptTokens: cached.promptTokens,
    completionTokens: cached.completionTokens,
    cachedTokens: cached.promptTokens, // Full prompt served from cache
    totalTokens: cached.totalTokens,
    statusCode: 200,
    durationMs,
    isStreaming: ctx.isStream,
  });

  if (ctx.clientKey && cached.completionTokens > 0) {
    incrementClientKeyTokens(ctx.clientKey.id, cached.completionTokens);
  }

  if (ctx.isStream) {
    const content = cached.responseJson?.choices?.[0]?.message?.content || "";
    const ssePayload = `data: ${JSON.stringify({
      id: `chatcmpl-cache-${Date.now()}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: ctx.model,
      choices: [{ index: 0, delta: { content }, finish_reason: "stop" }],
      usage: {
        prompt_tokens: cached.promptTokens,
        completion_tokens: cached.completionTokens,
        total_tokens: cached.totalTokens,
        prompt_tokens_details: { cached_tokens: cached.promptTokens },
      },
    })}\n\ndata: [DONE]\n\n`;

    return new Response(ssePayload, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        ...HIT_HEADERS,
      },
    });
  }

  return new Response(JSON.stringify(cached.responseJson), {
    status: 200,
    headers: { "Content-Type": "application/json", ...HIT_HEADERS },
  });
}

export function serveAnthropicCachedResponse(
  cached: CachedResponsePayload,
  ctx: CachedResponseContext,
): Response {
  ctx.finishActive();
  const durationMs = Math.max(1, Math.round(performance.now() - ctx.startTime));

  recordTelemetry({
    clientKeyId: ctx.clientKey?.id,
    clientKeyName: ctx.clientKey?.name,
    upstreamKeyId: ctx.upstreamKeyId,
    provider: "anthropic",
    endpoint: "/v1/messages",
    model: ctx.model,
    promptTokens: cached.promptTokens,
    completionTokens: cached.completionTokens,
    cachedTokens: cached.promptTokens, // Full prompt served from cache
    totalTokens: cached.totalTokens,
    statusCode: 200,
    durationMs,
    isStreaming: ctx.isStream,
  });

  if (ctx.clientKey && cached.completionTokens > 0) {
    incrementClientKeyTokens(ctx.clientKey.id, cached.completionTokens);
  }

  if (ctx.isStream) {
    const textContent =
      cached.responseJson?.content?.[0]?.text ||
      (typeof cached.responseJson?.content === "string" ? cached.responseJson.content : "");

    const sseChunks = [
      `event: message_start\ndata: ${JSON.stringify({
        type: "message_start",
        message: {
          id: `msg_cache_${Date.now()}`,
          type: "message",
          role: "assistant",
          model: ctx.model,
          usage: {
            input_tokens: cached.promptTokens,
            output_tokens: cached.completionTokens,
            cache_read_input_tokens: cached.promptTokens,
          },
        },
      })}\n\n`,
      `event: content_block_start\ndata: ${JSON.stringify({
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      })}\n\n`,
      `event: content_block_delta\ndata: ${JSON.stringify({
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: textContent },
      })}\n\n`,
      `event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n`,
      `event: message_delta\ndata: ${JSON.stringify({
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { output_tokens: cached.completionTokens },
      })}\n\n`,
      `event: message_stop\ndata: {"type":"message_stop"}\n\n`,
    ].join("");

    return new Response(sseChunks, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        ...HIT_HEADERS,
      },
    });
  }

  return new Response(JSON.stringify(cached.responseJson), {
    status: 200,
    headers: { "Content-Type": "application/json", ...HIT_HEADERS },
  });
}
