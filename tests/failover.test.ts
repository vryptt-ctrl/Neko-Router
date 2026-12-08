import { describe, expect, test } from "bun:test";
import {
  buildFailoverKeyCandidates,
  isRetryableStatus,
} from "../src/services/failover";

describe("buildFailoverKeyCandidates", () => {
  test("puts the primary key first and dedupes keys", () => {
    const result = buildFailoverKeyCandidates("a", [
      { key: "a" },
      { key: "a" },
      { key: "b" },
    ]);
    expect(result[0]).toBe("a");
    expect(result).toHaveLength(2);
    expect(new Set(result)).toEqual(new Set(["a", "b"]));
  });

  test("caps the attempts at maxAttempts", () => {
    const entries = Array.from({ length: 10 }, (_, i) => ({ key: `k${i}` }));
    const result = buildFailoverKeyCandidates("k0", entries, 3);
    expect(result).toHaveLength(3);
    expect(result[0]).toBe("k0");
  });

  test("returns the single key when only one exists", () => {
    expect(buildFailoverKeyCandidates("x", [{ key: "x" }])).toEqual(["x"]);
  });

  test("keeps the primary key when there are no entries", () => {
    expect(buildFailoverKeyCandidates("x", [])).toEqual(["x"]);
  });

  test("ignores empty and whitespace-only keys", () => {
    expect(buildFailoverKeyCandidates("", [{ key: " " }, { key: "a" }])).toEqual([
      "a",
    ]);
  });
});

describe("isRetryableStatus", () => {
  test("retries transient, auth and quota statuses", () => {
    for (const status of [401, 403, 429, 500, 502, 503, 529]) {
      expect(isRetryableStatus(status)).toBe(true);
    }
  });

  test("does not retry deterministic client errors", () => {
    for (const status of [400, 404, 413, 422]) {
      expect(isRetryableStatus(status)).toBe(false);
    }
  });
});
