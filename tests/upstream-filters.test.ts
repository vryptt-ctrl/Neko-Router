import { describe, expect, test } from "bun:test";
import type { ProviderPreset } from "../src/web/components/upstreams/presets";
import {
  filterCustomUpstreams,
  filterTableUpstreams,
  findUpstreamForPreset,
  getCurrentPresetFlags,
  getLinkedClientKeys,
  isBandelBanget,
  isOAuthUpstream,
} from "../src/web/components/upstreams/upstream-filters";
import type { UpstreamKeyItem } from "../src/web/lib/api/types";

function upstream(overrides: Partial<UpstreamKeyItem>): UpstreamKeyItem {
  return {
    id: "up_test",
    provider: "openai",
    name: "Test Provider",
    baseUrl: null,
    isActive: 1,
    weight: 1,
    createdAt: 0,
    updatedAt: 0,
    maskedKey: "",
    followUpstream: false,
    ...overrides,
  };
}

function preset(overrides: Partial<ProviderPreset>): ProviderPreset {
  return {
    id: "openai-codex",
    name: "OpenAI Codex",
    provider: "openai",
    baseUrl: "https://chatgpt.com/backend-api/codex/responses",
    iconBg: "",
    category: "oauth",
    ...overrides,
  };
}

const copilot = upstream({
  id: "up_cp",
  name: "GitHub Copilot",
  baseUrl: "https://api.githubcopilot.com",
});
const antigravity = upstream({
  id: "up_ag",
  name: "Antigravity",
  baseUrl: "https://daily-cloudcode-pa.googleapis.com",
});
const codex = upstream({
  id: "up_cx",
  name: "OpenAI Codex",
  baseUrl: "https://chatgpt.com/backend-api/codex",
});
const bandelFollow = upstream({
  id: "up_bandelbanget_follow",
  name: "BandelBanget",
  followUpstream: true,
});
const customOpenAI = upstream({
  id: "up_custom",
  name: "My Proxy",
  provider: "openai",
  baseUrl: "https://api.example.com/v1",
});
const customAnthropic = upstream({ id: "up_ant", name: "Claude Proxy", provider: "anthropic" });

describe("isOAuthUpstream", () => {
  test("detects Copilot, Antigravity and Codex by name or URL", () => {
    expect(isOAuthUpstream(copilot)).toBe(true);
    expect(isOAuthUpstream(antigravity)).toBe(true);
    expect(isOAuthUpstream(codex)).toBe(true);
  });

  test("rejects regular providers", () => {
    expect(isOAuthUpstream(customOpenAI)).toBe(false);
    expect(isOAuthUpstream(customAnthropic)).toBe(false);
  });
});

describe("isBandelBanget", () => {
  test("detects follow/input templates and the plain name", () => {
    expect(isBandelBanget(bandelFollow)).toBe(true);
    expect(isBandelBanget(upstream({ id: "up_bandelbanget_input", name: "X" }))).toBe(true);
    expect(isBandelBanget(upstream({ id: "x", name: "BandelBanget" }))).toBe(true);
  });

  test("rejects other providers", () => {
    expect(isBandelBanget(customOpenAI)).toBe(false);
  });
});

describe("filterCustomUpstreams", () => {
  const all = [copilot, antigravity, codex, bandelFollow, customOpenAI, customAnthropic];

  test("keeps only custom providers when there is no query", () => {
    expect(filterCustomUpstreams(all, "")).toEqual([customOpenAI, customAnthropic]);
  });

  test("matches by name, provider or base URL", () => {
    expect(filterCustomUpstreams(all, "my proxy")).toEqual([customOpenAI]);
    expect(filterCustomUpstreams(all, "anthropic")).toEqual([customAnthropic]);
    expect(filterCustomUpstreams(all, "example.com")).toEqual([customOpenAI]);
  });

  test("still hides BandelBanget/OAuth providers when they match", () => {
    expect(filterCustomUpstreams(all, "copilot")).toEqual([]);
    expect(filterCustomUpstreams(all, "bandel")).toEqual([]);
  });
});

describe("filterTableUpstreams", () => {
  const all = [copilot, bandelFollow, customOpenAI];

  test("returns everything without a query", () => {
    expect(filterTableUpstreams(all, "")).toBe(all);
  });

  test("narrows by query", () => {
    expect(filterTableUpstreams(all, "copilot")).toEqual([copilot]);
    expect(filterTableUpstreams(all, "example.com")).toEqual([customOpenAI]);
  });
});

describe("findUpstreamForPreset", () => {
  const all = [bandelFollow, customOpenAI, codex];

  test("matches the BandelBanget follow preset", () => {
    expect(findUpstreamForPreset(all, preset({ id: "bandelbanget-follow" }))).toBe(bandelFollow);
  });

  test("matches by domain", () => {
    expect(
      findUpstreamForPreset(all, preset({ id: "openai-codex", domainMatch: "backend-api/codex" })),
    ).toBe(codex);
  });

  test("falls back to a name containing the preset id", () => {
    expect(findUpstreamForPreset([upstream({ name: "My openai-codex" })], preset({}))?.name).toBe(
      "My openai-codex",
    );
  });

  test("returns undefined when nothing matches", () => {
    expect(findUpstreamForPreset([customOpenAI], preset({ id: "missing" }))).toBeUndefined();
  });
});

describe("getLinkedClientKeys", () => {
  const keys = [
    { id: "a", allowedProviders: JSON.stringify(["up_1"]) },
    { id: "b", allowedProviders: ["up_bandelbanget_follow"] },
    { id: "c", allowedProviders: JSON.stringify(["bb"]) },
    { id: "d", allowedProviders: null },
    { id: "e", allowedProviders: "{broken" },
  ];

  test("matches by upstream id, follow id or bb alias", () => {
    expect(getLinkedClientKeys(keys, "up_1").map((k) => k.id)).toEqual(["a", "b", "c"]);
    expect(getLinkedClientKeys(keys, "other").map((k) => k.id)).toEqual(["b", "c"]);
  });

  test("ignores missing, malformed or non-array values", () => {
    expect(getLinkedClientKeys(keys, undefined).map((k) => k.id)).toEqual(["b", "c"]);
    expect(getLinkedClientKeys([{ id: "x", allowedProviders: "{broken" }])).toEqual([]);
  });
});

describe("getCurrentPresetFlags", () => {
  test("detects the preset by id, alias or base URL", () => {
    expect(
      getCurrentPresetFlags(preset({ id: "github-copilot" }), "", "").isCurrentCopilotPreset,
    ).toBe(true);
    expect(getCurrentPresetFlags(null, "My Codex", "").isCurrentCodexPreset).toBe(true);
    expect(
      getCurrentPresetFlags(null, "", "https://daily-cloudcode-pa.googleapis.com")
        .isCurrentAntigravityPreset,
    ).toBe(true);
  });

  test("returns all false for an unrelated provider", () => {
    expect(getCurrentPresetFlags(null, "plain", "https://api.example.com")).toEqual({
      isCurrentCopilotPreset: false,
      isCurrentAntigravityPreset: false,
      isCurrentCodexPreset: false,
    });
  });
});
