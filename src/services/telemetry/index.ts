import { and, desc, eq, sql } from "drizzle-orm";
import { calculateTokenCost } from "../../shared/token-pricing";

export { calculateTokenCost };

import { db, sqlite } from "../../db";
import { type ToolLog, telemetryLogs, toolLogs, usageStats } from "../../db/schema";
import { activeRequestsMap, getActiveUpstreamIds } from "./active-requests";
import { usageStatId } from "./ids";

export interface LogTelemetryParams {
  clientKeyId?: string | null;
  clientKeyName?: string | null;
  upstreamKeyId?: string | null;
  provider: "openai" | "anthropic";
  endpoint: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  cachedTokens?: number;
  totalTokens: number;
  statusCode: number;
  durationMs: number;
  isStreaming: boolean;
  errorMessage?: string | null;
}

export function recordTelemetry(params: LogTelemetryParams): void {
  try {
    const id = `log_${crypto.randomUUID().replace(/-/g, "")}`;
    const now = Date.now();
    const promptTokens = params.promptTokens || 0;
    const completionTokens = params.completionTokens || 0;
    const cachedTokens = params.cachedTokens || 0;
    const totalTokens = params.totalTokens || promptTokens + completionTokens;
    const durationMs = params.durationMs || 0;
    const isSuccess = params.statusCode >= 200 && params.statusCode < 300 ? 1 : 0;

    db.insert(telemetryLogs)
      .values({
        id,
        clientKeyId: params.clientKeyId ?? null,
        clientKeyName: params.clientKeyName ?? null,
        upstreamKeyId: params.upstreamKeyId ?? null,
        provider: params.provider,
        endpoint: params.endpoint,
        model: params.model,
        promptTokens,
        completionTokens,
        cachedTokens,
        totalTokens,
        statusCode: params.statusCode,
        durationMs,
        isStreaming: params.isStreaming ? 1 : 0,
        errorMessage: params.errorMessage ?? null,
        createdAt: now,
      })
      .run();

    // Lifetime aggregate, independent of telemetry log retention.
    db.insert(usageStats)
      .values({
        id: usageStatId(params.clientKeyId, params.provider, params.model),
        clientKeyId: params.clientKeyId ?? null,
        clientKeyName: params.clientKeyName ?? null,
        provider: params.provider,
        model: params.model,
        requests: 1,
        successRequests: isSuccess,
        promptTokens,
        completionTokens,
        cachedTokens,
        totalTokens,
        totalDurationMs: durationMs,
        firstAt: now,
        lastAt: now,
      })
      .onConflictDoUpdate({
        target: usageStats.id,
        set: {
          clientKeyName: params.clientKeyName ?? null,
          requests: sql`${usageStats.requests} + 1`,
          successRequests: sql`${usageStats.successRequests} + ${isSuccess}`,
          promptTokens: sql`${usageStats.promptTokens} + ${promptTokens}`,
          completionTokens: sql`${usageStats.completionTokens} + ${completionTokens}`,
          cachedTokens: sql`${usageStats.cachedTokens} + ${cachedTokens}`,
          totalTokens: sql`${usageStats.totalTokens} + ${totalTokens}`,
          totalDurationMs: sql`${usageStats.totalDurationMs} + ${durationMs}`,
          lastAt: now,
        },
      })
      .run();
  } catch (e) {
    console.error("Failed to record telemetry log:", e);
  }
}

export interface LogToolTelemetryParams {
  clientKeyId?: string | null;
  clientKeyName?: string | null;
  toolType: "search" | "fetch";
  provider?: string | null;
  query?: string | null;
  url?: string | null;
  statusCode: number;
  durationMs: number;
  resultCount?: number;
  contentLength?: number;
  errorMessage?: string | null;
}

export function recordToolTelemetry(params: LogToolTelemetryParams): void {
  try {
    const id = `tool_${crypto.randomUUID().replace(/-/g, "")}`;
    db.insert(toolLogs)
      .values({
        id,
        clientKeyId: params.clientKeyId ?? null,
        clientKeyName: params.clientKeyName ?? null,
        toolType: params.toolType,
        provider: params.provider ?? null,
        query: params.query ?? null,
        url: params.url ?? null,
        statusCode: params.statusCode,
        durationMs: params.durationMs || 0,
        resultCount: params.resultCount || 0,
        contentLength: params.contentLength || 0,
        errorMessage: params.errorMessage ?? null,
        createdAt: Date.now(),
      })
      .run();
  } catch (e) {
    console.error("Failed to record tool telemetry log:", e);
  }
}

export interface ToolLogQuery {
  toolType?: "search" | "fetch" | null;
}

export function getRecentToolLogs(limit = 50, offset = 0, query: ToolLogQuery = {}): ToolLog[] {
  const conditions = [];
  if (query.toolType) {
    conditions.push(eq(toolLogs.toolType, query.toolType));
  }

  return db
    .select()
    .from(toolLogs)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(toolLogs.createdAt))
    .limit(limit)
    .offset(offset)
    .all();
}

export interface TelemetryStatsOptions {
  timeRangeMs?: number;
  since?: number;
  all?: boolean;
}

export function getTelemetryStats(params: number | TelemetryStatsOptions = 24 * 60 * 60 * 1000) {
  let isAll = false;
  let since = 0;

  if (typeof params === "number") {
    if (params <= 0) {
      isAll = true;
    } else {
      since = Date.now() - params;
    }
  } else if (params) {
    if (params.all) {
      isAll = true;
    } else if (params.since !== undefined && params.since > 0) {
      since = params.since;
    } else if (params.timeRangeMs !== undefined && params.timeRangeMs > 0) {
      since = Date.now() - params.timeRangeMs;
    } else if (params.timeRangeMs === 0) {
      isAll = true;
    } else {
      since = Date.now() - 24 * 60 * 60 * 1000;
    }
  } else {
    since = Date.now() - 24 * 60 * 60 * 1000;
  }

  // "All Time" reads from the persistent usage_stats aggregate so totals
  // survive telemetry log pruning. Time-range filters still use raw logs.
  let totalReq:
    | {
        count: number;
        promptTokens: number;
        completionTokens: number;
        cachedTokens: number;
        totalTokens: number;
        avgDuration: number;
      }
    | undefined;
  let successCount = 0;
  let rawModelStats: {
    model: string;
    provider: string;
    requests: number;
    promptTokens: number;
    completionTokens: number;
    cachedTokens: number;
    tokens: number;
  }[] = [];

  if (isAll) {
    const totals = db
      .select({
        count: sql<number>`coalesce(sum(${usageStats.requests}), 0)`,
        successRequests: sql<number>`coalesce(sum(${usageStats.successRequests}), 0)`,
        promptTokens: sql<number>`coalesce(sum(${usageStats.promptTokens}), 0)`,
        completionTokens: sql<number>`coalesce(sum(${usageStats.completionTokens}), 0)`,
        cachedTokens: sql<number>`coalesce(sum(${usageStats.cachedTokens}), 0)`,
        totalTokens: sql<number>`coalesce(sum(${usageStats.totalTokens}), 0)`,
        totalDurationMs: sql<number>`coalesce(sum(${usageStats.totalDurationMs}), 0)`,
      })
      .from(usageStats)
      .get();

    const count = Number(totals?.count || 0);
    const totalDurationMs = Number(totals?.totalDurationMs || 0);
    totalReq = {
      count,
      promptTokens: Number(totals?.promptTokens || 0),
      completionTokens: Number(totals?.completionTokens || 0),
      cachedTokens: Number(totals?.cachedTokens || 0),
      totalTokens: Number(totals?.totalTokens || 0),
      avgDuration: count > 0 ? totalDurationMs / count : 0,
    };
    successCount = Number(totals?.successRequests || 0);

    rawModelStats = db
      .select({
        model: usageStats.model,
        provider: usageStats.provider,
        requests: sql<number>`coalesce(sum(${usageStats.requests}), 0)`,
        promptTokens: sql<number>`coalesce(sum(${usageStats.promptTokens}), 0)`,
        completionTokens: sql<number>`coalesce(sum(${usageStats.completionTokens}), 0)`,
        cachedTokens: sql<number>`coalesce(sum(${usageStats.cachedTokens}), 0)`,
        tokens: sql<number>`coalesce(sum(${usageStats.totalTokens}), 0)`,
      })
      .from(usageStats)
      .groupBy(usageStats.model, usageStats.provider)
      .all();
  } else {
    const totalWhere = sql`${telemetryLogs.createdAt} >= ${since}`;

    // One grouped pass over the window feeds totals, success count and the
    // per-model breakdown. Previously this was three separate full scans.
    const grouped = db
      .select({
        model: telemetryLogs.model,
        provider: telemetryLogs.provider,
        requests: sql<number>`count(*)`,
        successRequests: sql<number>`coalesce(sum(case when ${telemetryLogs.statusCode} >= 200 and ${telemetryLogs.statusCode} < 300 then 1 else 0 end), 0)`,
        promptTokens: sql<number>`coalesce(sum(${telemetryLogs.promptTokens}), 0)`,
        completionTokens: sql<number>`coalesce(sum(${telemetryLogs.completionTokens}), 0)`,
        cachedTokens: sql<number>`coalesce(sum(${telemetryLogs.cachedTokens}), 0)`,
        tokens: sql<number>`coalesce(sum(${telemetryLogs.totalTokens}), 0)`,
        durationMs: sql<number>`coalesce(sum(${telemetryLogs.durationMs}), 0)`,
      })
      .from(telemetryLogs)
      .where(totalWhere)
      .groupBy(telemetryLogs.model, telemetryLogs.provider)
      .all();

    let count = 0;
    let promptTokens = 0;
    let completionTokens = 0;
    let cachedTokens = 0;
    let totalTokens = 0;
    let durationMs = 0;
    for (const row of grouped) {
      count += Number(row.requests || 0);
      successCount += Number(row.successRequests || 0);
      promptTokens += Number(row.promptTokens || 0);
      completionTokens += Number(row.completionTokens || 0);
      cachedTokens += Number(row.cachedTokens || 0);
      totalTokens += Number(row.tokens || 0);
      durationMs += Number(row.durationMs || 0);
    }

    totalReq = {
      count,
      promptTokens,
      completionTokens,
      cachedTokens,
      totalTokens,
      avgDuration: count > 0 ? durationMs / count : 0,
    };
    rawModelStats = grouped;
  }

  let totalCost = 0;
  const modelStats = rawModelStats.map((ms) => {
    const prompt = Number(ms.promptTokens || 0);
    const completion = Number(ms.completionTokens || 0);
    const cached = Number(ms.cachedTokens || 0);
    const cost = calculateTokenCost(ms.model, prompt, completion, cached);
    totalCost += cost;

    return {
      model: ms.model,
      provider: ms.provider,
      requests: Number(ms.requests || 0),
      promptTokens: prompt,
      completionTokens: completion,
      cachedTokens: cached,
      tokens: Number(ms.tokens || 0),
      estimatedCost: cost,
    };
  });

  if (
    totalCost === 0 &&
    ((totalReq?.promptTokens || 0) > 0 || (totalReq?.completionTokens || 0) > 0)
  ) {
    totalCost = calculateTokenCost(
      "default",
      totalReq?.promptTokens || 0,
      totalReq?.completionTokens || 0,
      totalReq?.cachedTokens || 0,
    );
  }

  return {
    totalRequests: totalReq?.count || 0,
    successRequests: successCount,
    totalPromptTokens: totalReq?.promptTokens || 0,
    totalCompletionTokens: totalReq?.completionTokens || 0,
    totalCachedTokens: totalReq?.cachedTokens || 0,
    totalTokens: totalReq?.totalTokens || 0,
    avgDurationMs: Math.round(totalReq?.avgDuration || 0),
    estimatedCost: totalCost,
    modelStats,
    activeUpstreamIds: getActiveUpstreamIds(),
    activeRequestsCount: activeRequestsMap.size,
  };
}

export function getRecentLogs(limit = 50, offset = 0) {
  return db
    .select()
    .from(telemetryLogs)
    .orderBy(desc(telemetryLogs.createdAt))
    .limit(limit)
    .offset(offset)
    .all();
}

export interface ModelStatusStats {
  model: string;
  totalRequests: number;
  successRequests: number;
  errorRequests: number;
  successRate: number;
  avgLatencyMs: number;
  minLatencyMs: number;
  maxLatencyMs: number;
  avgTps: number;
  maxTps: number;
  minTps: number;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  totalTokens: number;
  lastRequestAt: number | null;
  status: "operational" | "degraded" | "offline" | "idle";
}

export function getModelMetrics24h(
  sinceMs: number = 24 * 60 * 60 * 1000,
  clientKeyId?: string | null,
): Map<string, ModelStatusStats> {
  const since = Date.now() - sinceMs;
  // Optional scoping: when a client key is supplied, only that key's traffic
  // contributes to the model statistics (used by the Model Catalog page).
  const keyFilter = clientKeyId ? " AND client_key_id = ?" : "";
  const params: any[] = clientKeyId ? [since, clientKeyId] : [since];
  const rows = sqlite
    .query(`
      SELECT 
        model,
        COUNT(*) as total_requests,
        SUM(CASE WHEN status_code >= 200 AND status_code < 300 THEN 1 ELSE 0 END) as success_requests,
        SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) as error_requests,
        AVG(duration_ms) as avg_duration_ms,
        MIN(CASE WHEN status_code >= 200 AND status_code < 300 AND duration_ms > 0 THEN duration_ms ELSE NULL END) as min_duration_ms,
        MAX(CASE WHEN status_code >= 200 AND status_code < 300 THEN duration_ms ELSE NULL END) as max_duration_ms,
        SUM(prompt_tokens) as total_prompt_tokens,
        SUM(completion_tokens) as total_completion_tokens,
        SUM(cached_tokens) as total_cached_tokens,
        SUM(total_tokens) as total_tokens,
        AVG(CASE WHEN status_code >= 200 AND status_code < 300 AND duration_ms > 0 AND completion_tokens > 0 THEN (completion_tokens * 1000.0 / duration_ms) ELSE NULL END) as avg_tps,
        MAX(CASE WHEN status_code >= 200 AND status_code < 300 AND duration_ms > 0 AND completion_tokens > 0 THEN (completion_tokens * 1000.0 / duration_ms) ELSE NULL END) as max_tps,
        MIN(CASE WHEN status_code >= 200 AND status_code < 300 AND duration_ms > 0 AND completion_tokens > 0 THEN (completion_tokens * 1000.0 / duration_ms) ELSE NULL END) as min_tps,
        MAX(created_at) as last_request_at
      FROM telemetry_logs
      WHERE created_at >= ? AND status_code <> 400${keyFilter}
      GROUP BY model
    `)
    .all(...params) as any[];

  const map = new Map<string, ModelStatusStats>();

  for (const r of rows) {
    const totalRequests = Number(r.total_requests || 0);
    const successRequests = Number(r.success_requests || 0);
    const errorRequests = Number(r.error_requests || 0);
    const successRate =
      totalRequests > 0 ? Number(((successRequests / totalRequests) * 100).toFixed(2)) : 100.0;
    const avgLatencyMs = Math.round(Number(r.avg_duration_ms || 0));
    const minLatencyMs = Math.round(Number(r.min_duration_ms || 0));
    const maxLatencyMs = Math.round(Number(r.max_duration_ms || 0));

    let avgTps = Number((Number(r.avg_tps) || 0).toFixed(1));
    if (
      avgTps === 0 &&
      Number(r.total_completion_tokens || 0) > 0 &&
      avgLatencyMs > 0 &&
      totalRequests > 0
    ) {
      avgTps = Number(
        (Number(r.total_completion_tokens) / ((avgLatencyMs * totalRequests) / 1000)).toFixed(1),
      );
    }

    let status: "operational" | "degraded" | "offline" | "idle" = "idle";
    if (totalRequests > 0) {
      if (successRate >= 95) {
        status = "operational";
      } else if (successRate >= 50) {
        status = "degraded";
      } else {
        status = "offline";
      }
    }

    const stat: ModelStatusStats = {
      model: String(r.model),
      totalRequests,
      successRequests,
      errorRequests,
      successRate,
      avgLatencyMs,
      minLatencyMs,
      maxLatencyMs,
      avgTps,
      maxTps: Number((Number(r.max_tps) || 0).toFixed(1)),
      minTps: Number((Number(r.min_tps) || 0).toFixed(1)),
      promptTokens: Number(r.total_prompt_tokens || 0),
      completionTokens: Number(r.total_completion_tokens || 0),
      cachedTokens: Number(r.total_cached_tokens || 0),
      totalTokens: Number(r.total_tokens || 0),
      lastRequestAt: r.last_request_at ? Number(r.last_request_at) : null,
      status,
    };

    map.set(stat.model, stat);
  }

  return map;
}

export function deleteErrorTelemetryLogs(): number {
  try {
    const info = sqlite.run("DELETE FROM telemetry_logs WHERE status_code >= 400");
    if (info.changes > 0) {
      console.log(`[Telemetry] Cleared ${info.changes} failed/error telemetry records.`);
    }
    return info.changes;
  } catch (e) {
    console.error("Failed to clear error telemetry logs:", e);
    return 0;
  }
}

export * from "./active-requests";
export * from "./retention";
