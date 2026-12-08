export function estimateInputTokens(body: any): number {
  try {
    const serialized = JSON.stringify({
      system: body?.system,
      messages: body?.messages,
      tools: body?.tools,
    });
    return Math.max(0, Math.ceil(serialized.length / 4));
  } catch (_e) {
    return 0;
  }
}

/**
 * Convert an OpenAI Chat Completions SSE stream into an Anthropic Messages
 * SSE stream (`message_start`, `content_block_*`, `message_delta`,
 * `message_stop`), including streaming tool calls.
 */
