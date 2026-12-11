// Normalization of non-deterministic values before comparing two responses.
//
// The goal is to remove values that legitimately differ between two processes
// (random ids, wall-clock timestamps, measured durations) while keeping
// everything that is part of the API contract (status codes, token counts,
// model ids, permissions, flags, ...).

import { createHash } from "node:crypto";

import type { NormalizeOptions } from "./types.ts";

const TIMESTAMP_KEYS = new Set(
  [
    "created",
    "createdat",
    "updatedat",
    "lastusedat",
    "lastloginat",
    "last_request_at",
    "lastrequestat",
    "lastat",
    "timestamp",
    "expiresat",
    "usedat",
    "appliedat",
    "applied_at",
    "generatedat",
  ].map((key) => key.toLowerCase()),
);

const DURATION_KEYS = new Set(
  [
    "durationms",
    "duration_ms",
    "latencyms",
    "latency_ms",
    "avgdurationms",
    "avg_duration_ms",
    "avglatencyms",
    "avg_latency_ms",
    "minlatencyms",
    "min_latency_ms",
    "maxlatencyms",
    "max_latency_ms",
    "tps",
    "avgtps",
    "avg_tps",
    "mintps",
    "min_tps",
    "maxtps",
    "max_tps",
    "uptimeseconds",
    "uptime_seconds",
  ].map((key) => key.toLowerCase()),
);

const TOKEN_KEYS = new Set(["token", "session", "jwt", "accesstoken", "access_token"]);

const KEY_FIELD_RE =
  /^(key|apikey|api_key|maskedkey|masked_key|displaykey|display_key|secondkey)$/i;
const KEY_LIST_FIELD_RE = /^(apikeys|api_keys|maskedkeys|masked_keys)$/i;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_TOKEN_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const ID_TOKEN_RE =
  /\b(usr|ck|ak|up|inv|key|log|tool|toolu|call|req|msg|perm|pend|sub|ses|resp)_[A-Za-z0-9_-]+/g;
const MODEL_PERM_TOKEN_RE = /\bmodelperm-[A-Za-z0-9_-]+/g;
const CHAT_COMPLETION_TOKEN_RE = /\bchatcmpl-[A-Za-z0-9_-]+/g;
// The mock upstream binds an ephemeral port each run; backend ports also
// differ by design (3100 vs 3200), so loopback origins are not comparable.
const LOOPBACK_ORIGIN_RE = /https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+/g;
const JWT_RE = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;

// Key material is replaced by a short fingerprint: deterministic keys compare
// equal, different keys compare different, and no secret ends up in the report.
function fingerprint(value: string): string {
  if (value.length === 0) return value;
  const digest = createHash("sha256").update(value).digest("hex").slice(0, 12);
  return `<key:${digest}>`;
}

function normalizeString(value: string): string {
  if (JWT_RE.test(value)) return "<jwt>";
  if (UUID_RE.test(value)) return "<uuid>";

  const normalized = value
    .replace(LOOPBACK_ORIGIN_RE, "<loopback>")
    .replace(MODEL_PERM_TOKEN_RE, "<id:modelperm>")
    .replace(CHAT_COMPLETION_TOKEN_RE, "<id:chatcmpl>")
    .replace(UUID_TOKEN_RE, "<uuid>")
    .replace(ID_TOKEN_RE, (_match, prefix: string) => `<id:${prefix}>`);

  if (ISO_DATE_RE.test(normalized)) return "<timestamp>";
  return normalized;
}

function normalizeField(key: string, value: unknown, options: NormalizeOptions): unknown {
  const lower = key.toLowerCase();

  if (value === null || value === undefined) return value;

  if ((options.redactKeys ?? []).some((entry) => entry.toLowerCase() === lower)) {
    return typeof value === "string" && value.length > 0 ? "<redacted>" : value;
  }
  if (TIMESTAMP_KEYS.has(lower)) {
    return typeof value === "number" || typeof value === "string" ? "<timestamp>" : value;
  }
  if (DURATION_KEYS.has(lower)) {
    return typeof value === "number" ? "<duration>" : value;
  }
  if (TOKEN_KEYS.has(lower)) {
    return typeof value === "string" && value.length > 0 ? "<token>" : value;
  }
  if (KEY_FIELD_RE.test(key) && typeof value === "string") {
    return fingerprint(value);
  }
  if (KEY_LIST_FIELD_RE.test(key) && Array.isArray(value)) {
    return value.map((item) => (typeof item === "string" ? fingerprint(item) : item));
  }
  return value;
}

function normalizeValue(value: unknown, options: NormalizeOptions, parentKey?: string): unknown {
  if (typeof value === "string") return normalizeString(value);
  if (typeof value !== "object" || value === null) return value;

  if (Array.isArray(value)) {
    let normalized = value.map((item) => normalizeValue(item, options));
    const keep = parentKey ? keepArrayItems(parentKey, options) : undefined;
    if (keep) {
      const allowed = new Set(keep);
      normalized = normalized.filter((item) => {
        if (typeof item === "string") return allowed.has(item);
        const name = (item as Record<string, unknown> | null)?.name;
        return typeof name === "string" && allowed.has(name);
      });
    }
    if (parentKey && isSortedArrayKey(parentKey, options)) {
      normalized.sort((a, b) => stableStringify(a).localeCompare(stableStringify(b)));
    }
    return normalized;
  }

  const ignored = new Set((options.ignoreKeys ?? []).map((key) => key.toLowerCase()));
  const output: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (ignored.has(key.toLowerCase())) continue;
    const field = normalizeField(key, raw, options);
    output[key] = normalizeValue(field, options, key);
  }
  return output;
}

function isSortedArrayKey(key: string, options: NormalizeOptions): boolean {
  const lower = key.toLowerCase();
  return (options.sortArrays ?? []).some((entry) => entry.toLowerCase() === lower);
}

function keepArrayItems(key: string, options: NormalizeOptions): string[] | undefined {
  const lower = key.toLowerCase();
  for (const [entry, names] of Object.entries(options.keepArrayItems ?? {})) {
    if (entry.toLowerCase() === lower) return names;
  }
  return undefined;
}

/** Stable JSON stringify (object keys sorted) used for equality and sorting. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      output[key] = sortKeys((value as Record<string, unknown>)[key]);
    }
    return output;
  }
  return value;
}

export function normalize(value: unknown, options: NormalizeOptions = {}): unknown {
  return normalizeValue(value, options);
}

export interface SseEvent {
  event: string | null;
  data: unknown;
}

/**
 * Normalizes an SSE event sequence: event names are kept, JSON data payloads
 * are normalized with the same rules as regular JSON bodies and `[DONE]`
 * sentinels are preserved.
 */
export function normalizeSse(events: unknown, options: NormalizeOptions = {}): unknown {
  if (!Array.isArray(events)) return normalize(events, options);
  return (events as Array<{ event?: string | null; data?: unknown }>).map((event) => {
    const data = event?.data;
    if (typeof data === "string") {
      if (data === "[DONE]") return { event: event.event ?? null, data };
      try {
        return { event: event.event ?? null, data: normalize(JSON.parse(data), options) };
      } catch {
        return { event: event.event ?? null, data: normalizeString(data) };
      }
    }
    return { event: event?.event ?? null, data: normalize(data, options) };
  });
}
