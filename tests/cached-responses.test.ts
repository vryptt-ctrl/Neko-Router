import { describe, expect, test } from "bun:test";
import {
  serveAnthropicCachedResponse,
  serveOpenAICachedResponse,
} from "../src/services/proxy/cached-responses";

function context(overrides: Partial<Parameters<typeof serveOpenAICachedResponse>[1]> = {}) {
  let finished = 0;
  return {
    ctx: {
      model: "test-model",
      upstreamKeyId: "up_cache_test",
      clientKey: null,
      isStream: false,
      startTime: performance.now(),
      finishActive: () => {
        finished++;
      },
      ...overrides,
    },
    finishedCalls: () => finished,
  };
}

const cached = {
  responseJson: { choices: [{ message: { content: "cached answer" } }] },
  promptTokens: 10,
  completionTokens: 5,
  totalTokens: 15,
};

describe("serveOpenAICachedResponse", () => {
  test("returns the cached JSON with a HIT header and finishes the active request", async () => {
    const { ctx, finishedCalls } = context();
    const res = serveOpenAICachedResponse(cached, ctx);

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Cache-Status")).toBe("HIT");
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(await res.json()).toEqual(cached.responseJson);
    expect(finishedCalls()).toBe(1);
  });

  test("replays a cached stream as a single SSE chunk", async () => {
    const { ctx } = context({ isStream: true });
    const res = serveOpenAICachedResponse(cached, ctx);
    const text = await res.text();

    expect(res.headers.get("Content-Type")).toBe("text/event-stream");
    expect(text).toContain("cached answer");
    expect(text).toContain("data: [DONE]");
  });
});

describe("serveAnthropicCachedResponse", () => {
  test("returns the cached JSON with a HIT header", async () => {
    const { ctx, finishedCalls } = context();
    const res = serveAnthropicCachedResponse(
      { ...cached, responseJson: { content: [{ text: "anthropic cached" }] } },
      ctx,
    );

    expect(res.headers.get("X-Cache-Status")).toBe("HIT");
    expect(await res.json()).toEqual({ content: [{ text: "anthropic cached" }] });
    expect(finishedCalls()).toBe(1);
  });

  test("replays a cached stream as Anthropic SSE events", async () => {
    const { ctx } = context({ isStream: true });
    const res = serveAnthropicCachedResponse(
      { ...cached, responseJson: { content: [{ text: "anthropic cached" }] } },
      ctx,
    );
    const text = await res.text();

    expect(text).toContain("event: message_start");
    expect(text).toContain("anthropic cached");
    expect(text).toContain("event: message_stop");
  });
});
