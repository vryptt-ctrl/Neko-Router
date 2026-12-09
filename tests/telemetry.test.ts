import { describe, expect, test } from "bun:test";
import { sqlite } from "../src/db";
import { calculateTokenCost, pruneToolLogs } from "../src/services/telemetry";

const MILLION = 1_000_000;

describe("calculateTokenCost", () => {
  test("prices prompt, completion and cached tokens per model", () => {
    expect(calculateTokenCost("gpt-4o", MILLION, 0)).toBeCloseTo(2.5, 6);
    expect(calculateTokenCost("gpt-4o", 0, MILLION)).toBeCloseTo(10, 6);
    expect(calculateTokenCost("gpt-4o", MILLION, 0, MILLION)).toBeCloseTo(1.25, 6);
    expect(calculateTokenCost("gpt-4o-mini", MILLION, 0)).toBeCloseTo(0.15, 6);
    expect(calculateTokenCost("deepseek-chat", MILLION, 0)).toBeCloseTo(0.14, 6);
  });

  test("falls back to default rates for unknown models", () => {
    expect(calculateTokenCost("some-unknown-model", MILLION, 0)).toBeCloseTo(0.5, 6);
    expect(calculateTokenCost("some-unknown-model", 0, MILLION)).toBeCloseTo(1.5, 6);
  });

  test("never produces a negative prompt cost when cached > prompt", () => {
    const cost = calculateTokenCost("gpt-4o", 100, 0, 500);
    expect(cost).toBeGreaterThanOrEqual(0);
    expect(cost).toBeCloseTo((500 / MILLION) * 1.25, 10);
  });

  test("returns 0 for zero usage", () => {
    expect(calculateTokenCost("gpt-4o", 0, 0, 0)).toBe(0);
  });
});

describe("pruneToolLogs", () => {
  test("deletes rows older than the retention window and keeps recent ones", () => {
    const oldId = "test_old_tool_log";
    const newId = "test_new_tool_log";
    const now = Date.now();
    const insert =
      "INSERT INTO tool_logs (id, tool_type, status_code, duration_ms, result_count, content_length, created_at) VALUES (?, 'search', 200, 5, 1, 100, ?)";
    sqlite.run(insert, [oldId, now - 48 * 60 * 60 * 1000]);
    sqlite.run(insert, [newId, now]);

    expect(pruneToolLogs(24)).toBeGreaterThanOrEqual(1);

    const remaining = sqlite
      .query("SELECT id FROM tool_logs WHERE id IN (?, ?) ORDER BY id")
      .all(oldId, newId);
    expect(remaining).toEqual([{ id: newId }]);

    sqlite.run("DELETE FROM tool_logs WHERE id IN (?, ?)", [oldId, newId]);
  });

  test("does nothing when retention is disabled", () => {
    expect(pruneToolLogs(0)).toBe(0);
  });
});
