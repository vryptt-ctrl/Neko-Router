// OpenAI Chat Completions SSE stream -> Anthropic Messages SSE stream.

import { mapStopReason } from "./openai-response-to-anthropic";

export function createOpenAIToAnthropicStream(
  fallbackModel: string,
  estimatedInputTokens = 0,
): TransformStream<Uint8Array, Uint8Array> {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  let buffer = "";
  let started = false;
  let errored = false;
  let finalized = false;
  let textBlockIndex: number | null = null;
  let nextBlockIndex = 0;
  let hasToolUse = false;
  let stopReason: string | null = null;
  let outputChars = 0;
  let resolvedModel = fallbackModel;
  const toolBlocks = new Map<number, { index: number; id: string; name: string }>();
  const usage = { input: 0, output: 0, cached: 0 };

  const messageId = `msg_${crypto.randomUUID().replace(/-/g, "")}`;

  const emit = (
    controller: TransformStreamDefaultController<Uint8Array>,
    event: string,
    data: any,
  ) => {
    controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  };

  const ensureStarted = (controller: TransformStreamDefaultController<Uint8Array>) => {
    if (started) return;
    started = true;
    emit(controller, "message_start", {
      type: "message_start",
      message: {
        id: messageId,
        type: "message",
        role: "assistant",
        model: resolvedModel,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: {
          input_tokens: usage.input || estimatedInputTokens,
          output_tokens: 0,
        },
      },
    });
  };

  const closeTextBlock = (controller: TransformStreamDefaultController<Uint8Array>) => {
    if (textBlockIndex === null) return;
    emit(controller, "content_block_stop", {
      type: "content_block_stop",
      index: textBlockIndex,
    });
    textBlockIndex = null;
  };

  const startTextBlock = (controller: TransformStreamDefaultController<Uint8Array>) => {
    if (textBlockIndex !== null) return;
    textBlockIndex = nextBlockIndex++;
    emit(controller, "content_block_start", {
      type: "content_block_start",
      index: textBlockIndex,
      content_block: { type: "text", text: "" },
    });
  };

  const handleToolCalls = (
    calls: any[],
    controller: TransformStreamDefaultController<Uint8Array>,
  ) => {
    for (const call of calls) {
      if (!call) continue;
      const key = typeof call.index === "number" ? call.index : 0;
      let block = toolBlocks.get(key);

      if (!block) {
        if (!call.function?.name && !call.id) continue;
        closeTextBlock(controller);
        block = {
          index: nextBlockIndex++,
          id: call.id || `toolu_${crypto.randomUUID().replace(/-/g, "")}`,
          name: call.function?.name || "",
        };
        toolBlocks.set(key, block);
        hasToolUse = true;
        emit(controller, "content_block_start", {
          type: "content_block_start",
          index: block.index,
          content_block: {
            type: "tool_use",
            id: block.id,
            name: block.name,
            input: {},
          },
        });
      }

      const argsDelta = call.function?.arguments;
      if (typeof argsDelta === "string" && argsDelta.length > 0) {
        outputChars += argsDelta.length;
        emit(controller, "content_block_delta", {
          type: "content_block_delta",
          index: block.index,
          delta: { type: "input_json_delta", partial_json: argsDelta },
        });
      }
    }
  };

  const processChunk = (
    dataStr: string,
    controller: TransformStreamDefaultController<Uint8Array>,
  ) => {
    if (!dataStr || dataStr === "[DONE]") return;

    let parsed: any;
    try {
      parsed = JSON.parse(dataStr);
    } catch (_e) {
      return;
    }

    if (parsed?.error) {
      if (!errored) {
        errored = true;
        emit(controller, "error", {
          type: "error",
          error: {
            type: "api_error",
            message:
              parsed.error?.message ||
              (typeof parsed.error === "string" ? parsed.error : "Upstream error"),
          },
        });
      }
      return;
    }

    if (typeof parsed?.model === "string" && parsed.model.length > 0) {
      resolvedModel = parsed.model;
    }

    ensureStarted(controller);

    if (parsed?.usage) {
      if (typeof parsed.usage.prompt_tokens === "number") {
        usage.input = parsed.usage.prompt_tokens;
      }
      if (typeof parsed.usage.completion_tokens === "number") {
        usage.output = parsed.usage.completion_tokens;
      }
      const cached = parsed.usage.prompt_tokens_details?.cached_tokens;
      if (typeof cached === "number") usage.cached = cached;
    }

    const choice = Array.isArray(parsed?.choices) ? parsed.choices[0] : null;
    if (!choice) return;

    const delta = choice.delta || choice.message || {};

    const textDelta =
      typeof delta.content === "string"
        ? delta.content
        : typeof delta.refusal === "string"
          ? delta.refusal
          : "";
    if (textDelta.length > 0) {
      outputChars += textDelta.length;
      startTextBlock(controller);
      emit(controller, "content_block_delta", {
        type: "content_block_delta",
        index: textBlockIndex,
        delta: { type: "text_delta", text: textDelta },
      });
    }

    if (Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0) {
      handleToolCalls(delta.tool_calls, controller);
    } else if (delta.function_call) {
      handleToolCalls([{ index: 0, function: delta.function_call }], controller);
    }

    if (choice.finish_reason) {
      stopReason = String(choice.finish_reason);
    }
  };

  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      if (errored) return;
      buffer += decoder.decode(chunk, { stream: true });

      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(":")) continue;
        if (trimmed.startsWith("event:")) continue;
        if (!trimmed.startsWith("data:")) continue;
        processChunk(trimmed.slice(5).trim(), controller);
      }
    },
    flush(controller) {
      if (finalized) return;
      finalized = true;
      if (errored) return;

      if (buffer.trim().length > 0) {
        const trimmed = buffer.trim();
        if (trimmed.startsWith("data:")) {
          processChunk(trimmed.slice(5).trim(), controller);
        }
      }

      ensureStarted(controller);
      closeTextBlock(controller);

      for (const block of toolBlocks.values()) {
        emit(controller, "content_block_stop", {
          type: "content_block_stop",
          index: block.index,
        });
      }

      const outputTokens = usage.output > 0 ? usage.output : Math.ceil(outputChars / 4);
      const inputTokens = usage.input > 0 ? usage.input : estimatedInputTokens;

      const deltaUsage: any = { output_tokens: outputTokens };
      if (inputTokens > 0) deltaUsage.input_tokens = inputTokens;
      if (usage.cached > 0) {
        deltaUsage.cache_read_input_tokens = usage.cached;
      }

      emit(controller, "message_delta", {
        type: "message_delta",
        delta: {
          stop_reason: mapStopReason(stopReason, hasToolUse),
          stop_sequence: null,
        },
        usage: deltaUsage,
      });
      emit(controller, "message_stop", { type: "message_stop" });
    },
  });
}

/**
 * Pick a usable model from an upstream. When the requested model is not
 * available (for example Claude Code's `claude-*` ids against an
 * OpenAI-compatible provider) fall back to the provider's first enabled model.
 */
