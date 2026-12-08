// Incremental Server-Sent Events (SSE) helpers shared by every streaming
// proxy path (OpenAI, Anthropic and Codex compatible upstreams).

export interface SseLineReader {
  /** Decodes a chunk and returns the complete lines it produced. */
  push(chunk: Uint8Array): string[];
  /** Flushes the decoder and returns any remaining buffered text as lines. */
  flush(): string[];
}

/**
 * Splits a byte stream into lines without assuming chunk boundaries. Handles
 * multi-byte UTF-8 characters that are split across chunks.
 */
export function createSseLineReader(): SseLineReader {
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  const appendAndSplit = (text: string): string[] => {
    buffer += text;
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    return lines;
  };

  return {
    push(chunk) {
      return appendAndSplit(decoder.decode(chunk, { stream: true }));
    },
    flush() {
      const lines = appendAndSplit(decoder.decode());
      if (buffer.length > 0) {
        lines.push(buffer);
        buffer = "";
      }
      return lines;
    },
  };
}

export interface SseField {
  field: string;
  value: string;
}

/**
 * Parses one SSE line into its field/value pair (`data`, `event`, `id`,
 * `retry`, ...). Blank lines and comments return null.
 */
export function parseSseLine(line: string): SseField | null {
  if (!line || line.startsWith(":")) return null;

  const colon = line.indexOf(":");
  const field = colon === -1 ? line : line.slice(0, colon);
  let value = colon === -1 ? "" : line.slice(colon + 1);
  if (value.startsWith(" ")) value = value.slice(1);

  return { field, value };
}
