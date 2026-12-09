import { createSseLineReader } from "../../lib/sse";
import { incrementClientKeyTokens } from "../auth";
import { recordTelemetry } from "../telemetry";

type CancellableTransformer<I, O> = Transformer<I, O> & {
  cancel?(reason?: any): void | Promise<void>;
};

/** The handle returned by registerActiveRequest(). */
export interface ActiveRequestHandle {
  (): void;
  touch: () => void;
}

export interface StreamTelemetryOptions {
  model: string;
  upstreamKeyId: string;
  clientKey: { id: string; name: string } | null;
  statusCode: number;
  startTime: number;
  finishActive: ActiveRequestHandle;
  /** Clears the request timeout timer, when one is armed. */
  clearTimer?: () => void;
}

/**
 * Passthrough transform for OpenAI-compatible SSE streams. Chunks are
 * forwarded untouched (Codex responses are rewritten to Chat Completions
 * chunks) while token usage is parsed for telemetry.
 */
export function createOpenAIStreamTelemetry(
  options: StreamTelemetryOptions & { isCodex: boolean },
): TransformStream<Uint8Array, Uint8Array> {
  const { isCodex, model, upstreamKeyId, clientKey, statusCode, startTime, finishActive } = options;
  const sse = createSseLineReader();
  const encoder = new TextEncoder();

  let promptTokens = 0;
  let completionTokens = 0;
  let cachedTokens = 0;
  let totalTokens = 0;
  let estimatedTokens = 0;

  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      finishActive.touch();
      if (!isCodex) {
        // Instantly passthrough the raw chunk to client for standard providers
        controller.enqueue(chunk);
      }

      // Parse SSE chunk
      try {
        for (const line of sse.push(chunk)) {
          const trimmed = line.trim();
          if (isCodex) {
            if (trimmed.startsWith("data:")) {
              const dataStr = trimmed.slice(5).trim();
              if (dataStr === "[DONE]") {
                controller.enqueue(encoder.encode("data: [DONE]\n\n"));
                continue;
              }
              try {
                const parsed = JSON.parse(dataStr);
                if (
                  parsed.type === "response.output_text.delta" &&
                  typeof parsed.delta === "string"
                ) {
                  const openaiChunk = {
                    id: `chatcmpl-${Date.now()}`,
                    object: "chat.completion.chunk",
                    created: Math.floor(Date.now() / 1000),
                    model,
                    choices: [{ index: 0, delta: { content: parsed.delta }, finish_reason: null }],
                  };
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify(openaiChunk)}\n\n`));
                  estimatedTokens += 1;
                } else if (
                  parsed.type === "response.completed" ||
                  parsed.type === "response.done"
                ) {
                  const finalChunk = {
                    id: `chatcmpl-${Date.now()}`,
                    object: "chat.completion.chunk",
                    created: Math.floor(Date.now() / 1000),
                    model,
                    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
                  };
                  controller.enqueue(
                    encoder.encode(`data: ${JSON.stringify(finalChunk)}\n\ndata: [DONE]\n\n`),
                  );
                  if (parsed.response?.usage) {
                    promptTokens = parsed.response.usage.input_tokens || promptTokens;
                    completionTokens = parsed.response.usage.output_tokens || completionTokens;
                    totalTokens = promptTokens + completionTokens;
                  }
                }
              } catch {
                // Ignore partial JSON
              }
            }
          } else {
            // Standard OpenAI chunk telemetry parsing
            if (trimmed.startsWith("data:")) {
              const dataStr = trimmed.slice(5).trim();
              if (dataStr === "[DONE]") continue;
              try {
                const parsed = JSON.parse(dataStr);
                if (parsed?.usage) {
                  promptTokens = parsed.usage.prompt_tokens || promptTokens;
                  completionTokens = parsed.usage.completion_tokens || completionTokens;
                  totalTokens = parsed.usage.total_tokens || totalTokens;
                  const cTokens =
                    parsed.usage.prompt_tokens_details?.cached_tokens || parsed.usage.cached_tokens;
                  if (typeof cTokens === "number") {
                    cachedTokens = cTokens;
                  }
                }
                if (parsed?.choices?.[0]?.delta?.content) {
                  estimatedTokens += 1;
                }
              } catch (_e) {
                // Ignore partial or unparseable JSON in data line
              }
            }
          }
        }
      } catch (_e) {
        // Continue streaming regardless of telemetry parsing error
      }
    },
    flush() {
      options.clearTimer?.();
      finishActive();
      const durationMs = Math.round(performance.now() - startTime);
      if (totalTokens === 0 && estimatedTokens > 0) {
        completionTokens = estimatedTokens;
        totalTokens = completionTokens;
      }

      recordTelemetry({
        clientKeyId: clientKey?.id,
        clientKeyName: clientKey?.name,
        upstreamKeyId,
        provider: "openai",
        endpoint: "/v1/chat/completions",
        model,
        promptTokens,
        completionTokens,
        cachedTokens,
        totalTokens: totalTokens || promptTokens + completionTokens,
        statusCode,
        durationMs,
        isStreaming: true,
      });

      const finalTokens = totalTokens || promptTokens + completionTokens;
      if (clientKey && finalTokens > 0) {
        incrementClientKeyTokens(clientKey.id, finalTokens);
      }
    },
    cancel(_reason?: any) {
      options.clearTimer?.();
      finishActive();
    },
  } as CancellableTransformer<Uint8Array, Uint8Array>);
}

/**
 * Passthrough transform for Anthropic SSE streams. Forwards every chunk
 * untouched while reading usage from message_start / message_delta events.
 */
export function createAnthropicStreamTelemetry(
  options: StreamTelemetryOptions,
): TransformStream<Uint8Array, Uint8Array> {
  const { model, upstreamKeyId, clientKey, statusCode, startTime, finishActive } = options;
  const sse = createSseLineReader();

  let promptTokens = 0;
  let completionTokens = 0;
  let cachedTokens = 0;
  let currentEvent = "";

  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      finishActive.touch();
      // 1. Passthrough directly with no latency
      controller.enqueue(chunk);

      // 2. Parse Anthropic SSE events
      try {
        for (const line of sse.push(chunk)) {
          const trimmed = line.trim();
          if (trimmed.startsWith("event:")) {
            currentEvent = trimmed.slice(6).trim();
          } else if (trimmed.startsWith("data:")) {
            const dataStr = trimmed.slice(5).trim();
            if (!dataStr) continue;
            try {
              const parsed = JSON.parse(dataStr);
              if (currentEvent === "message_start" && parsed?.message?.usage) {
                promptTokens = parsed.message.usage.input_tokens || promptTokens;
                if (typeof parsed.message.usage.cache_read_input_tokens === "number") {
                  cachedTokens = parsed.message.usage.cache_read_input_tokens;
                }
              } else if (currentEvent === "message_delta" && parsed?.usage?.output_tokens) {
                completionTokens = parsed.usage.output_tokens;
              }
            } catch (_e) {
              // Ignore partial JSON
            }
          }
        }
      } catch (_e) {
        // Stream continues
      }
    },
    flush() {
      options.clearTimer?.();
      finishActive();
      const durationMs = Math.round(performance.now() - startTime);
      recordTelemetry({
        clientKeyId: clientKey?.id,
        clientKeyName: clientKey?.name,
        upstreamKeyId,
        provider: "anthropic",
        endpoint: "/v1/messages",
        model,
        promptTokens,
        completionTokens,
        cachedTokens,
        totalTokens: promptTokens + completionTokens,
        statusCode,
        durationMs,
        isStreaming: true,
      });

      if (clientKey && promptTokens + completionTokens > 0) {
        incrementClientKeyTokens(clientKey.id, promptTokens + completionTokens);
      }
    },
    cancel(_reason?: any) {
      options.clearTimer?.();
      finishActive();
    },
  } as CancellableTransformer<Uint8Array, Uint8Array>);
}
