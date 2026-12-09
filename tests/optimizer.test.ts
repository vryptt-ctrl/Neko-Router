import { describe, expect, test } from "bun:test";
import {
  applyRTKCompression,
  clearResponseCache,
  computeCacheKey,
  getCachedResponse,
  getOptimizationSettings,
  minifyContent,
  pruneResponseCache,
  setCachedResponse,
} from "../src/services/optimizer";

describe("applyRTKCompression", () => {
  test("collapses repeated whitespace and duplicate consecutive lines", () => {
    const input = "hello   world\nfoo\nfoo\nbar";
    expect(applyRTKCompression(input)).toBe("hello world\nfoo\nbar");
  });

  test("leaves very short text untouched", () => {
    expect(applyRTKCompression("a  b")).toBe("a  b");
  });
});

describe("minifyContent", () => {
  test("trims trailing whitespace and collapses repeated blank lines", () => {
    const input = "line one   \n\n\nline two  ";
    expect(minifyContent(input)).toBe("line one\n\nline two");
  });
});

describe("getOptimizationSettings", () => {
  test("returns safe defaults on a fresh database", () => {
    const opt = getOptimizationSettings();
    expect(opt.cacheEnabled).toBe(true);
    expect(opt.rtkCompression).toBe(false);
    expect(opt.cavemanMode).toBe(false);
    expect(opt.minifyPrompt).toBe(false);
    expect(opt.cacheTtlSeconds).toBe(3600);
    expect(opt.httpsOnly).toBe(false);
    expect(opt.requestTimeoutSeconds).toBe(0);
    expect(opt.modelPrefixEnabled).toBe(true);
  });
});

describe("computeCacheKey", () => {
  test("is deterministic for identical input", async () => {
    const messages = [{ role: "user", content: "hi" }];
    const a = await computeCacheKey("openai", "gpt-4o", messages, "k1:up1");
    const b = await computeCacheKey("openai", "gpt-4o", messages, "k1:up1");
    expect(a).toBe(b);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
  });

  test("differs when any component differs", async () => {
    const messages = [{ role: "user", content: "hi" }];
    const base = await computeCacheKey("openai", "gpt-4o", messages, "k1:up1");
    expect(await computeCacheKey("anthropic", "gpt-4o", messages, "k1:up1")).not.toBe(base);
    expect(await computeCacheKey("openai", "gpt-4o-mini", messages, "k1:up1")).not.toBe(base);
    expect(
      await computeCacheKey("openai", "gpt-4o", [{ role: "user", content: "yo" }], "k1:up1"),
    ).not.toBe(base);
    expect(await computeCacheKey("openai", "gpt-4o", messages, "k2:up1")).not.toBe(base);
  });
});

describe("response cache", () => {
  test("stores, reads, expires and clears entries", () => {
    clearResponseCache();
    setCachedResponse("h1", "openai", "gpt-4o", { ok: true }, 10, 5, 3600);

    const hit = getCachedResponse("h1");
    expect(hit).not.toBeNull();
    expect(hit!.responseJson).toEqual({ ok: true });
    expect(hit!.promptTokens).toBe(10);
    expect(hit!.completionTokens).toBe(5);
    expect(hit!.totalTokens).toBe(15);

    setCachedResponse("h2", "openai", "gpt-4o", { ok: false }, 1, 1, -1);
    expect(getCachedResponse("h2")).toBeNull();

    expect(clearResponseCache()).toEqual({ cleared: 1 });
    expect(getCachedResponse("h1")).toBeNull();
  });
});

describe("pruneResponseCache", () => {
  test("removes expired entries and keeps live ones", () => {
    clearResponseCache();
    setCachedResponse("expired", "openai", "gpt-4o", { ok: false }, 1, 1, -1);
    setCachedResponse("live", "openai", "gpt-4o", { ok: true }, 1, 1, 3600);

    expect(pruneResponseCache()).toBe(1);
    expect(getCachedResponse("expired")).toBeNull();
    expect(getCachedResponse("live")).not.toBeNull();

    clearResponseCache();
  });
});
