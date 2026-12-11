// Deep comparison + human readable report rendering.

import { stableStringify } from "./normalize.ts";
import type { Comparison, DiffEntry } from "./types.ts";

const MAX_DIFFS = 100;

function typeName(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

export function diffValues(expected: unknown, actual: unknown, path = ""): DiffEntry[] {
  const diffs: DiffEntry[] = [];
  walk(expected, actual, path, diffs);
  return diffs.slice(0, MAX_DIFFS);
}

function walk(expected: unknown, actual: unknown, path: string, diffs: DiffEntry[]): void {
  if (diffs.length >= MAX_DIFFS) return;

  if (
    expected === null ||
    actual === null ||
    typeof expected !== "object" ||
    typeof actual !== "object"
  ) {
    if (!Object.is(expected, actual)) {
      diffs.push({ path: path || "$", kind: "value", expected, actual });
    }
    return;
  }

  if (Array.isArray(expected) !== Array.isArray(actual)) {
    diffs.push({
      path: path || "$",
      kind: "type",
      expected: typeName(expected),
      actual: typeName(actual),
    });
    return;
  }

  if (Array.isArray(expected) && Array.isArray(actual)) {
    if (expected.length !== actual.length) {
      diffs.push({
        path: path || "$",
        kind: "length",
        expected: expected.length,
        actual: actual.length,
      });
    }
    const length = Math.min(expected.length, actual.length);
    for (let index = 0; index < length; index++) {
      walk(expected[index], actual[index], `${path}[${index}]`, diffs);
    }
    return;
  }

  const expectedObject = expected as Record<string, unknown>;
  const actualObject = actual as Record<string, unknown>;
  const keys = new Set([...Object.keys(expectedObject), ...Object.keys(actualObject)]);

  for (const key of keys) {
    const childPath = path ? `${path}.${key}` : key;
    const hasExpected = Object.hasOwn(expectedObject, key);
    const hasActual = Object.hasOwn(actualObject, key);

    if (!hasExpected) {
      diffs.push({ path: childPath, kind: "extra", actual: actualObject[key] });
      continue;
    }
    if (!hasActual) {
      diffs.push({ path: childPath, kind: "missing", expected: expectedObject[key] });
      continue;
    }
    walk(expectedObject[key], actualObject[key], childPath, diffs);
  }
}

export function bodiesEqual(expected: unknown, actual: unknown): boolean {
  return stableStringify(expected) === stableStringify(actual);
}

function preview(value: unknown, maxLength = 400): string {
  const text = typeof value === "string" ? JSON.stringify(value) : JSON.stringify(value);
  if (text === undefined) return String(value);
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

function renderDiff(diff: DiffEntry): string[] {
  const lines = [`  at ${diff.path} (${diff.kind})`];
  if (diff.kind === "missing") {
    lines.push(`    expected: ${preview(diff.expected)}`);
    lines.push("    actual:   <missing>");
  } else if (diff.kind === "extra") {
    lines.push("    expected: <missing>");
    lines.push(`    actual:   ${preview(diff.actual)}`);
  } else if (diff.kind === "length") {
    lines.push(`    expected length: ${String(diff.expected)}`);
    lines.push(`    actual length:   ${String(diff.actual)}`);
  } else {
    lines.push(`    expected: ${preview(diff.expected)}`);
    lines.push(`    actual:   ${preview(diff.actual)}`);
  }
  return lines;
}

export interface ReportMeta {
  mode: string;
  legacyLabel?: string;
  rustLabel: string;
  mockUpstream: string;
  snapshotSource: string;
  workDir: string;
  legacyLog?: string;
  rustLog?: string;
}

export function renderReport(comparisons: Comparison[], meta: ReportMeta): string {
  const lines: string[] = [];
  lines.push("Neko-Router differential parity report");
  lines.push("=======================================");
  lines.push(`mode:          ${meta.mode}`);
  if (meta.legacyLabel) lines.push(`legacy:        ${meta.legacyLabel}`);
  lines.push(`rust:          ${meta.rustLabel}`);
  lines.push(`mock upstream: ${meta.mockUpstream}`);
  lines.push(`snapshot:      ${meta.snapshotSource}`);
  lines.push(`work dir:      ${meta.workDir}`);
  if (meta.legacyLog) lines.push(`legacy log:    ${meta.legacyLog}`);
  if (meta.rustLog) lines.push(`rust log:      ${meta.rustLog}`);
  lines.push("");

  for (const comparison of comparisons) {
    if (comparison.status === "pass") {
      lines.push(`PASS ${comparison.name}`);
      continue;
    }
    if (comparison.status === "skip") {
      lines.push(`SKIP ${comparison.name}${comparison.note ? ` (${comparison.note})` : ""}`);
      continue;
    }
    if (comparison.status === "blocked") {
      lines.push(`BLOCKED ${comparison.name}${comparison.note ? ` (${comparison.note})` : ""}`);
      continue;
    }

    lines.push(`FAIL ${comparison.name}`);
    if (comparison.legacyStatus !== comparison.rustStatus) {
      lines.push(
        `  status: expected ${String(comparison.legacyStatus)}, actual ${String(comparison.rustStatus)}`,
      );
    }
    if (comparison.note) lines.push(`  note: ${comparison.note}`);
    for (const diff of comparison.diffs) {
      lines.push(...renderDiff(diff));
    }
  }

  const passed = comparisons.filter((entry) => entry.status === "pass").length;
  const failed = comparisons.filter((entry) => entry.status === "fail").length;
  const blocked = comparisons.filter((entry) => entry.status === "blocked").length;
  const skipped = comparisons.filter((entry) => entry.status === "skip").length;

  lines.push("");
  lines.push(`Summary: ${passed} passed, ${failed} failed, ${blocked} blocked, ${skipped} skipped`);
  return `${lines.join("\n")}\n`;
}
