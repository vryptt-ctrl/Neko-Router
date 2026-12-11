let messageSeq = 0;
export function uid(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch (_e) {
    // randomUUID is only available in secure contexts; fall through.
  }
  messageSeq += 1;
  return `msg_${Date.now().toString(36)}_${messageSeq.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

export function parseEventBlock(raw: string): { event: string; data: string } {
  let event = "";
  let data = "";
  for (const line of raw.split("\n")) {
    const clean = line.replace(/\r$/, "");
    if (clean.startsWith("event:")) event = clean.slice(6).trim();
    else if (clean.startsWith("data:")) data += clean.slice(5).trim();
  }
  return { event, data };
}

export async function readSSE(
  res: Response,
  onEvent: (event: string, data: string) => void,
): Promise<void> {
  if (!res.body) throw new Error("Streaming response has no body");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let match = buffer.match(/\r?\n\r?\n/);
      while (match && match.index !== undefined) {
        const raw = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        const { event, data } = parseEventBlock(raw);
        if (data) onEvent(event, data);
        match = buffer.match(/\r?\n\r?\n/);
      }
    }

    if (buffer.trim()) {
      const { event, data } = parseEventBlock(buffer);
      if (data) onEvent(event, data);
    }
  } finally {
    // Release the connection if the consumer aborted or a handler threw.
    try {
      await reader.cancel();
    } catch (_e) {
      // Stream already errored or closed.
    }
  }
}

export type StreamFlush = (chunks: ReadonlyMap<string, string>) => void;

export interface StreamBuffer {
  append(id: string, chunk: string): void;
  flush(): void;
  dispose(): void;
}

const FLUSH_INTERVAL_MS = 50;

/**
 * Coalesces streamed text per message id and flushes it at most once per
 * animation frame (or every ~50ms where rAF is unavailable), so a token stream
 * triggers one state update per frame instead of one per token.
 */
export function createStreamBuffer(onFlush: StreamFlush): StreamBuffer {
  const pending = new Map<string, string>();
  let frame: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancel = () => {
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const flush = () => {
    cancel();
    if (pending.size === 0) return;
    const chunks = new Map(pending);
    pending.clear();
    onFlush(chunks);
  };

  const schedule = () => {
    if (frame !== null || timer !== null) return;
    if (typeof requestAnimationFrame === "function") {
      frame = requestAnimationFrame(() => {
        frame = null;
        flush();
      });
    } else {
      timer = setTimeout(() => {
        timer = null;
        flush();
      }, FLUSH_INTERVAL_MS);
    }
  };

  return {
    append(id, chunk) {
      if (!chunk) return;
      pending.set(id, (pending.get(id) || "") + chunk);
      schedule();
    },
    flush,
    dispose() {
      cancel();
      pending.clear();
    },
  };
}

export function extractErrorMessage(payload: any, fallback: string): string {
  return payload?.error?.message || payload?.message || payload?.error?.error?.message || fallback;
}
