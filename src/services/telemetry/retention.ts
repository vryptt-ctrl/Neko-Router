import { env } from "../../config/env";
import { sqlite } from "../../db";
import { usageStatId } from "./ids";

const USAGE_BACKFILL_KEY = "usage_stats_backfill_v1";

export function markUsageStatsBackfilled(): void {
  try {
    sqlite.run(
      "INSERT INTO usage_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [USAGE_BACKFILL_KEY, String(Date.now())],
    );
  } catch (e) {
    console.error("Failed to mark usage stats backfill:", e);
  }
}

/**
 * Seed the persistent usage_stats aggregate from telemetry_logs.
 * Runs once (guarded by usage_meta), so old/imported history is captured
 * before telemetry retention prunes the raw rows.
 */
export function backfillUsageStats(force = false): number {
  try {
    if (!force) {
      const done = sqlite
        .query("SELECT value FROM usage_meta WHERE key = ?")
        .get(USAGE_BACKFILL_KEY);
      if (done) return 0;
    }

    const rows = sqlite
      .query(`
 SELECT
 client_key_id AS clientKeyId,
 max(client_key_name) AS clientKeyName,
 provider,
 model,
 count(*) AS requests,
 sum(CASE WHEN status_code >= 200 AND status_code < 300 THEN 1 ELSE 0 END) AS successRequests,
 coalesce(sum(prompt_tokens), 0) AS promptTokens,
 coalesce(sum(completion_tokens), 0) AS completionTokens,
 coalesce(sum(cached_tokens), 0) AS cachedTokens,
 coalesce(sum(total_tokens), 0) AS totalTokens,
 coalesce(sum(duration_ms), 0) AS totalDurationMs,
 min(created_at) AS firstAt,
 max(created_at) AS lastAt
 FROM telemetry_logs
 GROUP BY client_key_id, provider, model
 `)
      .all() as {
      clientKeyId: string | null;
      clientKeyName: string | null;
      provider: string;
      model: string;
      requests: number;
      successRequests: number;
      promptTokens: number;
      completionTokens: number;
      cachedTokens: number;
      totalTokens: number;
      totalDurationMs: number;
      firstAt: number;
      lastAt: number;
    }[];

    const insert = sqlite.prepare(`
 INSERT INTO usage_stats (
 id, client_key_id, client_key_name, provider, model,
 requests, success_requests, prompt_tokens, completion_tokens,
 cached_tokens, total_tokens, total_duration_ms, first_at, last_at
 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
 `);

    const tx = sqlite.transaction(() => {
      sqlite.run("DELETE FROM usage_stats");
      for (const r of rows) {
        insert.run(
          usageStatId(r.clientKeyId, r.provider, r.model),
          r.clientKeyId ?? null,
          r.clientKeyName ?? null,
          r.provider,
          r.model,
          Number(r.requests) || 0,
          Number(r.successRequests) || 0,
          Number(r.promptTokens) || 0,
          Number(r.completionTokens) || 0,
          Number(r.cachedTokens) || 0,
          Number(r.totalTokens) || 0,
          Number(r.totalDurationMs) || 0,
          Number(r.firstAt) || 0,
          Number(r.lastAt) || 0,
        );
      }
      markUsageStatsBackfilled();
    });
    tx();

    if (rows.length > 0) {
      console.log(
        `[Telemetry] Backfilled lifetime usage stats for ${rows.length} model/key combinations.`,
      );
    }
    return rows.length;
  } catch (e) {
    console.error("Failed to backfill usage stats:", e);
    return 0;
  }
}

/**
 * Resolve telemetry retention from the TELEMETRY_RETENTION_HOURS env var.
 * Default 24h; 0 explicitly disables pruning (keep full log history).
 */
export function getTelemetryRetentionHours(): number {
  return env.telemetryRetentionHours;
}

export function pruneTelemetryLogs(retentionHours = getTelemetryRetentionHours()): number {
  // Retention disabled: never delete historical telemetry logs.
  if (!retentionHours || retentionHours <= 0) return 0;
  try {
    const cutoff = Date.now() - retentionHours * 60 * 60 * 1000;
    const info = sqlite.run("DELETE FROM telemetry_logs WHERE created_at < ?", [cutoff]);
    if (info.changes > 0) {
      console.log(
        `[Telemetry] Auto-pruned ${info.changes} old telemetry records (retention: ${retentionHours}h).`,
      );
    }
    return info.changes;
  } catch (e) {
    console.error("Failed to prune old telemetry logs:", e);
    return 0;
  }
}

/**
 * Prune tool-call logs with the same retention window as telemetry logs.
 * Without this the tool_logs table grows forever on every web search/fetch.
 */
export function pruneToolLogs(retentionHours = getTelemetryRetentionHours()): number {
  if (!retentionHours || retentionHours <= 0) return 0;
  try {
    const cutoff = Date.now() - retentionHours * 60 * 60 * 1000;
    const info = sqlite.run("DELETE FROM tool_logs WHERE created_at < ?", [cutoff]);
    if (info.changes > 0) {
      console.log(
        `[Telemetry] Auto-pruned ${info.changes} old tool log records (retention: ${retentionHours}h).`,
      );
    }
    return info.changes;
  } catch (e) {
    console.error("Failed to prune old tool logs:", e);
    return 0;
  }
}
