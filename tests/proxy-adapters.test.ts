import { describe, expect, test } from "bun:test";
import { normalizeDeveloperRole } from "../src/services/proxy/request-normalize";
import {
  adaptAnthropicResponseToOpenAI,
  adaptOpenAIResponseToAnthropic,
} from "../src/services/proxy/response-adapters";

describe("normalizeDeveloperRole", () => {
  test("rewrites developer messages to system", () => {
    const body = {
      messages: [
        { role: "developer", content: "be nice" },
        { role: "user", content: "hi" },
      ],
    };
    expect(normalizeDeveloperRole(body).messages).toEqual([
      { role: "system", content: "be nice" },
      { role: "user", content: "hi" },
    ]);
  });

  test("returns the same object when nothing changes", () => {
    const body = { messages: [{ role: "user", content: "hi" }] };
    expect(normalizeDeveloperRole(body)).toBe(body);
  });

  test("ignores bodies without a messages array", () => {
    expect(normalizeDeveloperRole({ input: "x" })).toEqual({ input: "x" });
    expect(normalizeDeveloperRole(null)).toBeNull();
  });
});

describe("adaptAnthropicResponseToOpenAI", () => {
  test("maps an Anthropic error into an OpenAI error envelope", async () => {
    const upstream = new Response(
      JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "slow down" } }),
      { status: 429, headers: { "Content-Type": "application/json" } },
    );

    const adapted = await adaptAnthropicResponseToOpenAI(upstream, "gpt-4o", false);
    const body = await adapted.json();

    expect(adapted.status).toBe(429);
    expect(body.error.type).toBe("rate_limit_error");
    expect(body.error.message).toBe("slow down");
    expect(body.error.code).toBe("upstream_error");
  });

  test("converts a non-streaming Anthropic message into an OpenAI completion", async () => {
    const upstream = new Response(
      JSON.stringify({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-test",
        content: [{ type: "text", text: "hello" }],
        stop_reason: "end_turn",
        usage: { input_tokens: 3, output_tokens: 2 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

    const adapted = await adaptAnthropicResponseToOpenAI(upstream, "gpt-target", false);
    const body = await adapted.json();

    expect(adapted.headers.get("Content-Type")).toBe("application/json");
    expect(body.object).toBe("chat.completion");
    expect(body.model).toBe("claude-test");
    expect(body.choices[0].message.content).toBe("hello");
  });
});

describe("adaptOpenAIResponseToAnthropic", () => {
  test("maps an OpenAI error into an Anthropic error envelope", async () => {
    const upstream = new Response(JSON.stringify({ error: { message: "unauthorized" } }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });

    const adapted = await adaptOpenAIResponseToAnthropic(upstream, "claude-target", 10, false);
    const body = await adapted.json();

    expect(adapted.status).toBe(401);
    expect(body.type).toBe("error");
    expect(body.error.type).toBe("authentication_error");
    expect(body.error.message).toBe("unauthorized");
  });

  test("converts a non-streaming OpenAI completion into an Anthropic message", async () => {
    const upstream = new Response(
      JSON.stringify({
        id: "chatcmpl-1",
        model: "gpt-4o",
        choices: [{ message: { role: "assistant", content: "hi there" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 4, completion_tokens: 2 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );

    const adapted = await adaptOpenAIResponseToAnthropic(upstream, "claude-target", 10, false);
    const body = await adapted.json();

    expect(body.type).toBe("message");
    expect(body.role).toBe("assistant");
    expect(body.content[0]).toEqual({ type: "text", text: "hi there" });
    expect(body.usage.input_tokens).toBe(4);
  });
});
