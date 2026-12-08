import { describe, expect, test } from "bun:test";
import {
  parseAllowedProviders,
  parseUpstreamKeyEntries,
  parseUpstreamModels,
  resolveUpstreamModelId,
} from "../src/services/router";
import type { UpstreamKey } from "../src/db/schema";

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

describe("parseUpstreamModels", () => {
  test("parses a valid JSON array", () => {
    const models = parseUpstreamModels(
      JSON.stringify([{ id: "gpt-4o", enabled: true }])
    );
    expect(models).toHaveLength(1);
    expect(models[0]!.id).toBe("gpt-4o");
  });

  test("returns [] for null or invalid JSON", () => {
    expect(parseUpstreamModels(null)).toEqual([]);
    expect(parseUpstreamModels("not-json")).toEqual([]);
    expect(parseUpstreamModels(JSON.stringify({ id: "x" }))).toEqual([]);
  });
});

describe("parseUpstreamKeyEntries", () => {
  test("parses string keys and drops placeholders", () => {
    const entries = parseUpstreamKeyEntries(
      JSON.stringify(["sk-real", "bb-default", "sk-bb-placeholder", "  "])
    );
    expect(entries.map((e) => e.key)).toEqual(["sk-real"]);
  });

  test("preserves object metadata", () => {
    const entries = parseUpstreamKeyEntries(
      JSON.stringify([
        {
          id: "k1",
          name: "Prod",
          key: "sk-1",
          isActive: false,
          refreshToken: "rt",
          expiresAt: 123,
        },
      ])
    );
    expect(entries[0]).toMatchObject({
      id: "k1",
      name: "Prod",
      key: "sk-1",
      isActive: false,
      refreshToken: "rt",
      expiresAt: 123,
    });
  });

  test("falls back to the single apiKey column", () => {
    const entries = parseUpstreamKeyEntries(null, "sk-fallback");
    expect(entries).toHaveLength(1);
    expect(entries[0]!.key).toBe("sk-fallback");
  });

  test("returns [] when nothing usable exists", () => {
    expect(parseUpstreamKeyEntries(null, "bb-default")).toEqual([]);
  });
});

describe("parseAllowedProviders", () => {
  test("parses a JSON array of ids", () => {
    expect(parseAllowedProviders(JSON.stringify(["up_1", "openai"]))).toEqual([
      "up_1",
      "openai",
    ]);
  });

  test("returns [] for null or malformed input", () => {
    expect(parseAllowedProviders(null)).toEqual([]);
    expect(parseAllowedProviders("{oops")).toEqual([]);
  });
});

describe("resolveUpstreamModelId", () => {
  const upstream = fakeUpstream({
    models: JSON.stringify([
      { id: "deepseek-ai/deepseek-v4.1-flash-1017", enabled: true },
      { id: "gpt-4o", enabled: true },
    ]),
  });

  test("restores the full vendor namespace for a stripped alias", () => {
    expect(resolveUpstreamModelId(upstream, "deepseek-v4.1-flash-1017")).toBe(
      "deepseek-ai/deepseek-v4.1-flash-1017"
    );
  });

  test("strips a router prefix before matching", () => {
    expect(resolveUpstreamModelId(upstream, "openai/gpt-4o")).toBe("gpt-4o");
  });

  test("strips a configured custom prefix", () => {
    const prefixed = fakeUpstream({
      prefix: "hive",
      models: JSON.stringify([{ id: "gpt-4o", enabled: true }]),
    });
    expect(resolveUpstreamModelId(prefixed, "hive/gpt-4o")).toBe("gpt-4o");
  });

  test("returns the requested id when nothing matches", () => {
    expect(resolveUpstreamModelId(upstream, "unknown-model")).toBe(
      "unknown-model"
    );
  });

  test("returns the requested id when the upstream has no model list", () => {
    const empty = fakeUpstream({ models: null });
    expect(resolveUpstreamModelId(empty, "anything")).toBe("anything");
  });
});
