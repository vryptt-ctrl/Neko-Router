// Shared types for the differential parity harness.

export type Side = "legacy" | "rust";

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/**
 * How a request authenticates.
 *
 * - `none`     no credentials
 * - `session`  dashboard session: cookie when available + owner bearer JWT
 * - `router`   router integration key (`nr-api-...`) via `x-api-key`
 * - `client`   client key (`sk-neko-...`) via `Authorization: Bearer`
 * - `client-x` client key via `x-api-key`
 */
export type AuthMode = "none" | "session" | "router" | "client" | "client-x";

export interface NormalizeOptions {
  /** Object keys to drop entirely before comparing. */
  ignoreKeys?: string[];
  /** Object keys whose array value should be sorted (order not meaningful). */
  sortArrays?: string[];
  /**
   * Object keys whose array should keep only the listed entries. Entries are
   * matched by the `name` field (or by the value itself for string arrays).
   * Used when the Rust side intentionally exposes a superset of the legacy API.
   */
  keepArrayItems?: Record<string, string[]>;
  /** Object keys whose value is random but should still be compared for shape. */
  redactKeys?: string[];
}

export interface Step {
  /** Unique, stable name used in the report and in golden snapshots. */
  name: string;
  group: "setup" | "matrix";
  method: HttpMethod;
  path: string;
  auth?: AuthMode;
  headers?: Record<string, string>;
  body?: unknown;
  /** Variable name -> dot path into the response body (`user.id`) or `$header.<name>`. */
  capture?: Record<string, string>;
  /** Parse the body as an SSE event sequence. */
  stream?: boolean;
  /** Store `Set-Cookie: session=...` from the response (default true). */
  storeCookie?: boolean;
  /** Expected HTTP status (single value or list). */
  expectStatus?: number | number[];
  /** Abort the side when the request fails or a capture is missing. */
  required?: boolean;
  normalize?: NormalizeOptions;
  /** Sleep after the request, e.g. before reading telemetry. */
  settleMs?: number;
  note?: string;
}

export interface StepResult {
  name: string;
  status: number;
  headers: Record<string, string>;
  body: unknown;
  rawBody: string;
  durationMs: number;
}

export interface SideRun {
  side: Side;
  results: Map<string, StepResult>;
  /** Set when a required step failed and the remaining steps were skipped. */
  error?: string;
  blocked: string[];
}

export interface DiffEntry {
  path: string;
  kind: "missing" | "extra" | "value" | "type" | "length";
  expected?: unknown;
  actual?: unknown;
}

export interface Comparison {
  name: string;
  group: "setup" | "matrix";
  status: "pass" | "fail" | "skip" | "blocked";
  legacyStatus?: number;
  rustStatus?: number;
  diffs: DiffEntry[];
  note?: string;
}
