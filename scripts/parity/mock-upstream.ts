// Deterministic mock upstream used by both backends during parity runs.
//
// OpenAI upstreams are addressed as `<mock>/v1/chat/completions`, Anthropic
// upstreams as `<mock>/v1/messages`, matching how the router builds upstream
// URLs from a provider base URL.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export interface MockUpstream {
  url: string;
  port: number;
  requests: Array<{ method: string; path: string; body: string }>;
  close: () => Promise<void>;
}

const OPENAI_ID = "chatcmpl-parity-fixed";
const ANTHROPIC_ID = "msg_parity_fixed";
const CREATED = 1_700_000_000;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(text),
  });
  res.end(text);
}

function sse(res: ServerResponse, events: string[]): void {
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  for (const event of events) res.write(event);
  res.end();
}

function openAIChunk(model: string, delta: unknown, finishReason: string | null): string {
  return `data: ${JSON.stringify({
    id: OPENAI_ID,
    object: "chat.completion.chunk",
    created: CREATED,
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  })}\n\n`;
}

function openAiResponse(model: string, stream: boolean): string | string[] {
  const content = "Hello from the mock OpenAI upstream.";
  if (!stream) {
    return JSON.stringify({
      id: OPENAI_ID,
      object: "chat.completion",
      created: CREATED,
      model,
      choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
      usage: {
        prompt_tokens: 11,
        completion_tokens: 7,
        total_tokens: 18,
        prompt_tokens_details: { cached_tokens: 3 },
      },
    });
  }

  return [
    openAIChunk(model, { role: "assistant", content: "" }, null),
    openAIChunk(model, { content: "Hello" }, null),
    openAIChunk(model, { content: " from the mock OpenAI upstream." }, null),
    openAIChunk(model, {}, "stop"),
    `data: ${JSON.stringify({
      id: OPENAI_ID,
      object: "chat.completion.chunk",
      created: CREATED,
      model,
      choices: [],
      usage: {
        prompt_tokens: 11,
        completion_tokens: 7,
        total_tokens: 18,
        prompt_tokens_details: { cached_tokens: 3 },
      },
    })}\n\n`,
    "data: [DONE]\n\n",
  ];
}

function anthropicEvents(model: string): string[] {
  const event = (name: string, data: unknown) =>
    `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  return [
    event("message_start", {
      type: "message_start",
      message: {
        id: ANTHROPIC_ID,
        type: "message",
        role: "assistant",
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: {
          input_tokens: 12,
          output_tokens: 1,
          cache_read_input_tokens: 2,
        },
      },
    }),
    event("ping", { type: "ping" }),
    event("content_block_start", {
      type: "content_block_start",
      index: 0,
      content_block: { type: "text", text: "" },
    }),
    event("content_block_delta", {
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: "Hello from the mock Anthropic upstream." },
    }),
    event("content_block_stop", { type: "content_block_stop", index: 0 }),
    event("message_delta", {
      type: "message_delta",
      delta: { stop_reason: "end_turn", stop_sequence: null },
      usage: { output_tokens: 6 },
    }),
    event("message_stop", { type: "message_stop" }),
  ];
}

function anthropicResponse(model: string, stream: boolean): string | string[] {
  if (!stream) {
    return JSON.stringify({
      id: ANTHROPIC_ID,
      type: "message",
      role: "assistant",
      model,
      content: [{ type: "text", text: "Hello from the mock Anthropic upstream." }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 12, output_tokens: 6, cache_read_input_tokens: 2 },
    });
  }
  return anthropicEvents(model);
}

function parseJson(text: string): Record<string, any> {
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export async function startMockUpstream(): Promise<MockUpstream> {
  const requests: MockUpstream["requests"] = [];

  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const path = (req.url ?? "/").split("?")[0] ?? "/";
    const body = await readBody(req);
    requests.push({ method: req.method ?? "GET", path, body });

    if (req.method === "GET" && (path === "/v1/models" || path === "/models")) {
      json(res, 200, {
        object: "list",
        data: [
          { id: "parity-gpt", object: "model", created: CREATED, owned_by: "openai" },
          { id: "parity-gpt-alt", object: "model", created: CREATED, owned_by: "openai" },
        ],
      });
      return;
    }

    if (
      req.method === "POST" &&
      (path === "/v1/chat/completions" || path === "/chat/completions")
    ) {
      const parsed = parseJson(body);
      const model = typeof parsed.model === "string" ? parsed.model : "parity-gpt";
      const stream = Boolean(parsed.stream);
      const response = openAiResponse(model, stream);
      if (stream) sse(res, response as string[]);
      else json(res, 200, JSON.parse(response as string));
      return;
    }

    if (req.method === "POST" && (path === "/v1/messages" || path === "/messages")) {
      const parsed = parseJson(body);
      const model = typeof parsed.model === "string" ? parsed.model : "parity-claude";
      const stream = Boolean(parsed.stream);
      const response = anthropicResponse(model, stream);
      if (stream) sse(res, response as string[]);
      else json(res, 200, JSON.parse(response as string));
      return;
    }

    if (req.method === "GET" && path === "/__health") {
      json(res, 200, { status: "ok" });
      return;
    }

    json(res, 404, { error: { message: `Mock upstream has no route for ${req.method} ${path}` } });
  };

  const server: Server = createServer((req, res) => {
    handler(req, res).catch((error) => {
      json(res, 500, { error: { message: String(error) } });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Mock upstream failed to bind a TCP port");
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    port: address.port,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
