// Defensive normalization for model entries coming from the API. A partial or
// outdated payload must never crash the whole catalog tab.

import type { RouterModelAllTime, RouterModelItem, RouterModelSummary24h } from "../../lib/api";

export const EMPTY_SUMMARY_24H: RouterModelSummary24h = {
  total_requests: 0,
  success_requests: 0,
  error_requests: 0,
  success_rate: 100,
  avg_latency_ms: 0,
  min_latency_ms: 0,
  max_latency_ms: 0,
  avg_tps: 0,
  min_tps: 0,
  max_tps: 0,
  prompt_tokens: 0,
  completion_tokens: 0,
  cached_tokens: 0,
  total_tokens: 0,
  last_request_at: null,
};

export const EMPTY_ALL_TIME: RouterModelAllTime = {
  total_requests: 0,
  success_requests: 0,
  success_rate: 100,
  avg_latency_ms: 0,
  prompt_tokens: 0,
  completion_tokens: 0,
  cached_tokens: 0,
  total_tokens: 0,
  last_request_at: null,
};

const num = (value: unknown, fallback = 0): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

/** Fills missing numeric fields so rows can never throw on `.toFixed`/access. */
export function normalizeModelForView(model: RouterModelItem): RouterModelItem {
  const summary = model.summary_24h;
  const allTime = model.all_time;

  return {
    ...model,
    id: model.id || "",
    name: model.name || model.id || "",
    root: model.root || model.id || "",
    provider: model.provider || "NekoRouter",
    type: model.type || "chat",
    status: model.status || "idle",
    context_source: model.context_source ?? "default",
    capabilities: model.capabilities || {},
    latency_ms: num(model.latency_ms),
    tps: num(model.tps),
    summary_24h: {
      ...EMPTY_SUMMARY_24H,
      ...(summary || {}),
      total_requests: num(summary?.total_requests),
      success_requests: num(summary?.success_requests),
      error_requests: num(summary?.error_requests),
      success_rate: num(summary?.success_rate, 100),
      avg_latency_ms: num(summary?.avg_latency_ms),
      min_latency_ms: num(summary?.min_latency_ms),
      max_latency_ms: num(summary?.max_latency_ms),
      avg_tps: num(summary?.avg_tps),
      min_tps: num(summary?.min_tps),
      max_tps: num(summary?.max_tps),
      prompt_tokens: num(summary?.prompt_tokens),
      completion_tokens: num(summary?.completion_tokens),
      cached_tokens: num(summary?.cached_tokens),
      total_tokens: num(summary?.total_tokens),
      last_request_at: summary?.last_request_at ?? null,
    },
    all_time: {
      ...EMPTY_ALL_TIME,
      ...(allTime || {}),
      total_requests: num(allTime?.total_requests),
      success_requests: num(allTime?.success_requests),
      success_rate: num(allTime?.success_rate, 100),
      avg_latency_ms: num(allTime?.avg_latency_ms),
      prompt_tokens: num(allTime?.prompt_tokens),
      completion_tokens: num(allTime?.completion_tokens),
      cached_tokens: num(allTime?.cached_tokens),
      total_tokens: num(allTime?.total_tokens),
      last_request_at: allTime?.last_request_at ?? null,
    },
  };
}
