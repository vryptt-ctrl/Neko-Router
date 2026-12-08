import { describe, expect, test } from "bun:test";
import type { UpstreamKey } from "../src/db/schema";
import {
  anthropicToOpenAI,
  estimateInputTokens,
  openAIToAnthropic,
  resolveCompatModel,
} from "../src/services/anthropic-compat";

function fakeUpstream(overrides: Partial<UpstreamKey>): UpstreamKey {
  return {
    id: "up_test",
    provider: "openai",
    name: "Test Provider",
    prefix: null,
    apiKey: "sk-test",
    apiKeys: null,
    models: null,
    baseUrl: null,
    isActive: 1,
    roundRobin: 1,
    weight: 1,
    followUpstream: 0,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

describe("estimateInputTokens", () => {
  test("grows with payload size and never goes negative", () => {
    const small = estimateInputTokens({ messages: [{ role: "user", content: "hi" }] });
    const large = estimateInputTokens({
      messages: [{ role: "user", content: "hi ".repeat(500) }],
    });
    expect(small).toBeGreaterThan(0);
    expect(large).toBeGreaterThan(small);
  });
});

describe("anthropicToOpenAI", () => {
  test("maps system and user messages", () => {
    const converted = anthropicToOpenAI({
      model: "claude-3-5-sonnet",
      system: "You are helpful.",
      messages: [{ role: "user", content: "Hello" }],
    });
    expect(converted.model).toBe("claude-3-5-sonnet");
    expect(converted.messages[0]).toEqual({
      role: "system",
      content: "You are helpful.",
    });
    expect(converted.messages[1]).toMatchObject({ role: "user" });
  });

  test("converts assistant tool_use into OpenAI tool_calls", () => {
    const converted = anthropicToOpenAI({
      messages: [
        {
          role: "assistant",
          content: [
            { type: "tool_use", id: "toolu_1", name: "get_weather", input: { city: "Jakarta" } },
          ],
        },
      ],
    });
    const assistant = converted.messages[0];
    expect(assistant.role).toBe("assistant");
    expect(assistant.tool_calls[0]).toMatchObject({
      id: "toolu_1",
      type: "function",
      function: { name: "get_weather" },
    });
    expect(JSON.parse(assistant.tool_calls[0].function.arguments)).toEqual({
      city: "Jakarta",
    });
  });
});

describe("openAIToAnthropic", () => {
  test("wraps a chat completion into an Anthropic message", () => {
    const message = openAIToAnthropic(
      {
        id: "chatcmpl-abc",
        model: "gpt-4o",
        choices: [
          { message: { role: "assistant", content: "Hello there" }, finish_reason: "stop" },
        ],
        usage: { prompt_tokens: 7, completion_tokens: 3 },
      },
      "fallback-model",
    );

    expect(message.type).toBe("message");
    expect(message.role).toBe("assistant");
    expect(message.id).toBe("msg_abc");
    expect(message.model).toBe("gpt-4o");
    expect(message.content).toEqual([{ type: "text", text: "Hello there" }]);
    expect(message.usage.input_tokens).toBe(7);
    expect(message.usage.output_tokens).toBe(3);
  });

  test("uses the fallback model when the upstream omits one", () => {
    const message = openAIToAnthropic({ choices: [] }, "fallback-model");
    expect(message.model).toBe("fallback-model");
  });
});

describe("resolveCompatModel", () => {
  const upstream = fakeUpstream({
    models: JSON.stringify([
      { id: "openai/gpt-4o", enabled: true },
      { id: "openai/gpt-4o-mini", enabled: true },
    ]),
  });

  test("keeps the requested model when it matches a clean id", () => {
    expect(resolveCompatModel(upstream, "gpt-4o-mini")).toBe("openai/gpt-4o-mini");
  });

  test("falls back to the first enabled model for unknown ids", () => {
    expect(resolveCompatModel(upstream, "claude-3-5-sonnet")).toBe("openai/gpt-4o");
  });

  test("passes the requested model through for follow-upstream providers", () => {
    const follow = fakeUpstream({ followUpstream: 1 });
    expect(resolveCompatModel(follow, "claude-3-5-sonnet")).toBe("claude-3-5-sonnet");
  });

  test("returns the requested model when the upstream has no model list", () => {
    expect(resolveCompatModel(fakeUpstream({}), "whatever")).toBe("whatever");
  });
});
