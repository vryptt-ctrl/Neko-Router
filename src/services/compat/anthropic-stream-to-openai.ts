// Anthropic Messages SSE stream -> OpenAI Chat Completions SSE stream.

import { buildOpenAIUsage, mapAnthropicStopReason } from "./anthropic-response-to-openai";

export function createAnthropicToOpenAIStream(
  fallbackModel: string,
): TransformStream<Uint8Array, Uint8Array> {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  let buffer = "";
  let currentEvent = "";
  let started = false;
  let finalized = false;
  let model = fallbackModel;
  let messageId = `chatcmpl-${crypto.randomUUID().replace(/-/g, "")}`;
  const created = Math.floor(Date.now() / 1000);
  let stopReason: any = null;
  let usage: any = {};
  let nextToolIndex = 0;
  const toolBlocks = new Map<number, { toolIndex: number; id: string; name: string }>();

  const emitPayload = (controller: TransformStreamDefaultController<Uint8Array>, payload: any) => {
    controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
  };

  const emitChunk = (
    controller: TransformStreamDefaultController<Uint8Array>,
    delta: any,
    finishReason: any,
    includeUsage = false,
  ) => {
    const payload: any = {
      id: messageId,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta, finish_reason: finishReason }],
    };
    if (includeUsage) payload.usage = buildOpenAIUsage(usage);
    emitPayload(controller, payload);
  };

  const ensureStarted = (controller: TransformStreamDefaultController<Uint8Array>) => {
    if (started) return;
    started = true;
    emitChunk(controller, { role: "assistant" }, null);
  };

  const finalize = (controller: TransformStreamDefaultController<Uint8Array>) => {
    if (finalized) return;
    finalized = true;
    ensureStarted(controller);
    const finishReason = mapAnthropicStopReason(stopReason, toolBlocks.size > 0);
    emitChunk(controller, {}, finishReason, true);
    controller.enqueue(encoder.encode("data: [DONE]\n\n"));
  };

  const processEvent = (
    eventName: string,
    dataStr: string,
    controller: TransformStreamDefaultController<Uint8Array>,
  ) => {
    if (!dataStr) return;

    let parsed: any;
    try {
      parsed = JSON.parse(dataStr);
    } catch (_e) {
      return;
    }

    const type = eventName || parsed?.type || "";

    if (type === "error" || parsed?.type === "error") {
      if (finalized) return;
      finalized = true;
      emitPayload(controller, {
        error: {
          message:
            parsed?.error?.message ||
            (typeof parsed?.error === "string" ? parsed.error : "Upstream error"),
          type: "api_error",
        },
      });
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      return;
    }

    if (type === "ping") return;

    if (type === "message_start") {
      const message = parsed?.message || {};
      if (message.id) {
        messageId = String(message.id).replace(/^msg_/, "chatcmpl-");
      }
      if (message.model) model = message.model;
      if (message.usage) usage = { ...usage, ...message.usage };
      ensureStarted(controller);
      return;
    }

    ensureStarted(controller);

    if (type === "content_block_start") {
      const block = parsed?.content_block || {};
      const blockIndex = typeof parsed?.index === "number" ? parsed.index : 0;
      if (block.type === "tool_use") {
        const toolIndex = nextToolIndex++;
        toolBlocks.set(blockIndex, {
          toolIndex,
          id: block.id || `call_${crypto.randomUUID().replace(/-/g, "")}`,
          name: block.name || "",
        });
        emitChunk(
          controller,
          {
            tool_calls: [
              {
                index: toolIndex,
                id: block.id || `call_${crypto.randomUUID().replace(/-/g, "")}`,
                type: "function",
                function: { name: block.name || "", arguments: "" },
              },
            ],
          },
          null,
        );
      }
      return;
    }

    if (type === "content_block_delta") {
      const delta = parsed?.delta || {};
      if (delta.type === "text_delta" && typeof delta.text === "string" && delta.text.length > 0) {
        emitChunk(controller, { content: delta.text }, null);
      } else if (
        delta.type === "thinking_delta" &&
        typeof delta.thinking === "string" &&
        delta.thinking.length > 0
      ) {
        emitChunk(controller, { reasoning_content: delta.thinking }, null);
      } else if (
        delta.type === "input_json_delta" &&
        typeof delta.partial_json === "string" &&
        delta.partial_json.length > 0
      ) {
        const blockIndex = typeof parsed?.index === "number" ? parsed.index : 0;
        const toolIndex = toolBlocks.get(blockIndex)?.toolIndex ?? 0;
        emitChunk(
          controller,
          {
            tool_calls: [{ index: toolIndex, function: { arguments: delta.partial_json } }],
          },
          null,
        );
      }
      return;
    }

    if (type === "message_delta") {
      if (parsed?.delta?.stop_reason) stopReason = parsed.delta.stop_reason;
      if (parsed?.usage) usage = { ...usage, ...parsed.usage };
      return;
    }

    if (type === "message_stop") {
      finalize(controller);
    }
  };

  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      if (finalized) return;
      buffer += decoder.decode(chunk, { stream: true });

      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (trimmed.startsWith("event:")) {
          currentEvent = trimmed.slice(6).trim();
          continue;
        }
        if (!trimmed.startsWith("data:")) continue;
        processEvent(currentEvent, trimmed.slice(5).trim(), controller);
        currentEvent = "";
      }
    },
    flush(controller) {
      if (buffer.trim().length > 0) {
        const trimmed = buffer.trim();
        if (trimmed.startsWith("data:")) {
          processEvent(currentEvent, trimmed.slice(5).trim(), controller);
        }
      }
      finalize(controller);
    },
  });
}
