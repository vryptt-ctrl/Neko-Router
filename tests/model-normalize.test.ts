import { describe, expect, test } from "bun:test";
import {
  EMPTY_ALL_TIME,
  EMPTY_SUMMARY_24H,
  normalizeModelForView,
} from "../src/web/components/models/normalize";
import type { RouterModelItem } from "../src/web/lib/api/types";

function model(overrides: Partial<RouterModelItem>): RouterModelItem {
  return {
    id: "m1",
    name: "Model 1",
    provider: "NekoRouter",
    owned_by: "NekoRouter",
    description: "",
    type: "chat",
    root: "m1",
    context_window: 1000,
    capabilities: {},
    status: "operational",
    latency_ms: 10,
    tps: 2,
    summary_24h: EMPTY_SUMMARY_24H,
    all_time: EMPTY_ALL_TIME,
    ...overrides,
  };
}

describe("normalizeModelForView", () => {
  test("keeps complete models intact", () => {
    const normalized = normalizeModelForView(
      model({
        summary_24h: { ...EMPTY_SUMMARY_24H, total_requests: 5, avg_tps: 3.2 },
        all_time: { ...EMPTY_ALL_TIME, total_requests: 9 },
      }),
    );
    expect(normalized.summary_24h.total_requests).toBe(5);
    expect(normalized.summary_24h.avg_tps).toBe(3.2);
    expect(normalized.all_time.total_requests).toBe(9);
  });

  test("fills missing summary and all-time blocks", () => {
    const normalized = normalizeModelForView(
      model({ summary_24h: undefined as any, all_time: undefined as any }),
    );
    expect(normalized.summary_24h).toEqual(EMPTY_SUMMARY_24H);
    expect(normalized.all_time).toEqual(EMPTY_ALL_TIME);
  });

  test("replaces non-finite or missing numeric fields", () => {
    const normalized = normalizeModelForView(
      model({
        latency_ms: Number.NaN,
        tps: undefined as any,
        summary_24h: {
          ...EMPTY_SUMMARY_24H,
          total_requests: undefined as any,
          success_rate: Number.NaN,
          avg_tps: undefined as any,
        },
      }),
    );
    expect(normalized.latency_ms).toBe(0);
    expect(normalized.tps).toBe(0);
    expect(normalized.summary_24h.total_requests).toBe(0);
    expect(normalized.summary_24h.success_rate).toBe(100);
    expect(normalized.summary_24h.avg_tps).toBe(0);
  });

  test("derives display fields when missing", () => {
    const normalized = normalizeModelForView(
      model({ id: "", name: "", root: "", provider: "", type: "", status: undefined as any }),
    );
    expect(normalized.id).toBe("");
    expect(normalized.name).toBe("");
    expect(normalized.root).toBe("");
    expect(normalized.provider).toBe("NekoRouter");
    expect(normalized.type).toBe("chat");
    expect(normalized.status).toBe("idle");
    expect(normalized.capabilities).toEqual({});
  });
});
