import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../src/db";
import { clientKeys, telemetryLogs } from "../src/db/schema";
import {
  type ActiveRequestHandle,
  createAnthropicStreamTelemetry,
  createOpenAIStreamTelemetry,
} from "../src/services/proxy/stream-telemetry";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function activeHandle(): {
  handle: ActiveRequestHandle;
  calls: { finish: number; touch: number };
} {
  const calls = { finish: 0, touch: 0 };
  const handle = (() => {
    calls.finish++;
  }) as ActiveRequestHandle;
  handle.touch = () => {
    calls.touch++;
  };
  return { handle, calls };
}

async function pipe(
  stream: TransformStream<Uint8Array, Uint8Array>,
  chunks: string[],
): Promise<string> {
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const outputs: Uint8Array[] = [];

  const reading = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) outputs.push(value);
    }
  })();

  for (const chunk of chunks) {
    await writer.write(encoder.encode(chunk));
  }
  await writer.close();
  await reading;

  return outputs.map((output) => decoder.decode(output)).join("");
}

function lastLogFor(upstreamKeyId: string) {
  return db
    .select()
    .from(telemetryLogs)
    .where(eq(telemetryLogs.upstreamKeyId, upstreamKeyId))
    .get();
}

describe("createOpenAIStreamTelemetry", () => {
  test("passes chunks through and records usage from the final chunk", async () => {
    const { handle, calls } = activeHandle();
    let cleared = 0;
    const chunks = [
      'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n',
      'data: {"usage":{"prompt_tokens":10,"completion_tokens":4,"total_tokens":14,"prompt_tokens_details":{"cached_tokens":3}}}\n\n',
      "data: [DONE]\n\n",
    ];

    const output = await pipe(
      createOpenAIStreamTelemetry({
        isCodex: false,
        model: "gpt-test",
        upstreamKeyId: "up_test_openai_stream",
        clientKey: null,
        statusCode: 200,
        startTime: performance.now(),
        finishActive: handle,
        clearTimer: () => {
          cleared++;
        },
      }),
      chunks,
    );

    expect(output).toBe(chunks.join(""));
    expect(calls.touch).toBeGreaterThan(0);
    expect(calls.finish).toBe(1);
    expect(cleared).toBe(1);

    const log = lastLogFor("up_test_openai_stream");
    expect(log?.promptTokens).toBe(10);
    expect(log?.completionTokens).toBe(4);
    expect(log?.cachedTokens).toBe(3);
    expect(log?.totalTokens).toBe(14);
    expect(log?.isStreaming).toBe(1);
  });

  test("estimates completion tokens when the upstream omits usage", async () => {
    const { handle } = activeHandle();
    const chunks = [
      'data: {"choices":[{"delta":{"content":"a"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"b"}}]}\n\n',
      "data: [DONE]\n\n",
    ];

    await pipe(
      createOpenAIStreamTelemetry({
        isCodex: false,
        model: "gpt-test",
        upstreamKeyId: "up_test_openai_estimate",
        clientKey: null,
        statusCode: 200,
        startTime: performance.now(),
        finishActive: handle,
      }),
      chunks,
    );

    const log = lastLogFor("up_test_openai_estimate");
    expect(log?.completionTokens).toBe(2);
    expect(log?.totalTokens).toBe(2);
  });

  test("rewrites Codex responses events into Chat Completions chunks", async () => {
    const { handle } = activeHandle();
    const output = await pipe(
      createOpenAIStreamTelemetry({
        isCodex: true,
        model: "gpt-test",
        upstreamKeyId: "up_test_codex_stream",
        clientKey: null,
        statusCode: 200,
        startTime: performance.now(),
        finishActive: handle,
      }),
      [
        'data: {"type":"response.output_text.delta","delta":"hello"}\n\n',
        'data: {"type":"response.completed","response":{"usage":{"input_tokens":5,"output_tokens":2}}}\n\n',
      ],
    );

    expect(output).toContain('"content":"hello"');
    expect(output).toContain("data: [DONE]");

    const log = lastLogFor("up_test_codex_stream");
    expect(log?.promptTokens).toBe(5);
    expect(log?.completionTokens).toBe(2);
  });

  test("increments the client key quota after a streamed request", async () => {
    const keyId = "ck_test_stream_quota";
    db.insert(clientKeys)
      .values({ id: keyId, name: "stream test", key: "sk-stream-test", createdAt: Date.now() })
      .run();

    const { handle } = activeHandle();
    await pipe(
      createOpenAIStreamTelemetry({
        isCodex: false,
        model: "gpt-test",
        upstreamKeyId: "up_test_openai_quota",
        clientKey: { id: keyId, name: "stream test" },
        statusCode: 200,
        startTime: performance.now(),
        finishActive: handle,
      }),
      ['data: {"usage":{"prompt_tokens":6,"completion_tokens":4,"total_tokens":10}}\n\n'],
    );

    const row = db.select().from(clientKeys).where(eq(clientKeys.id, keyId)).get();
    expect(row?.usedTokens).toBe(10);
  });
});

describe("createAnthropicStreamTelemetry", () => {
  test("passes chunks through and records message_start/message_delta usage", async () => {
    const { handle, calls } = activeHandle();
    const chunks = [
      'event: message_start\ndata: {"message":{"usage":{"input_tokens":20,"cache_read_input_tokens":8}}}\n\n',
      'event: content_block_delta\ndata: {"delta":{"text":"hello"}}\n\n',
      'event: message_delta\ndata: {"usage":{"output_tokens":7}}\n\n',
    ];

    const output = await pipe(
      createAnthropicStreamTelemetry({
        model: "claude-test",
        upstreamKeyId: "up_test_anthropic_stream",
        clientKey: null,
        statusCode: 200,
        startTime: performance.now(),
        finishActive: handle,
      }),
      chunks,
    );

    expect(output).toBe(chunks.join(""));
    expect(calls.touch).toBeGreaterThan(0);
    expect(calls.finish).toBe(1);

    const log = lastLogFor("up_test_anthropic_stream");
    expect(log?.promptTokens).toBe(20);
    expect(log?.completionTokens).toBe(7);
    expect(log?.cachedTokens).toBe(8);
    expect(log?.totalTokens).toBe(27);
    expect(log?.provider).toBe("anthropic");
  });
});
