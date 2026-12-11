import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import {
  apiRequest,
  calculateTokenCost,
  type TelemetryLogItem,
  type TelemetryStats,
  type UpstreamKeyItem,
} from "../lib/api";
import { BaseUrlBar } from "./dashboard/BaseUrlBar";
import { MetricsCards } from "./dashboard/MetricsCards";
import { ModelBreakdown } from "./dashboard/ModelBreakdown";
import { RouterTopology } from "./dashboard/RouterTopology";
import type { TimeFilter } from "./dashboard/utils";
import { Button, PageHeader, Skeleton } from "./ui";

const TIME_FILTERS: TimeFilter[] = ["Today", "24h", "7D", "30D", "All"];

const ACTIVE_POLL_FAST_MS = 1200;
const ACTIVE_POLL_IDLE_MS = 5000;
const RECENT_ACTIVITY_WINDOW_MS = 120_000;

/** Compares two id lists ignoring order so identical polls don't trigger a render. */
function sameIdSet(a: string[], b: string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  for (let i = 0; i < sortedA.length; i++) {
    if (sortedA[i] !== sortedB[i]) return false;
  }
  return true;
}

export const DashboardTab: React.FC = () => {
  const [stats, setStats] = useState<TelemetryStats | null>(null);
  const [upstreams, setUpstreams] = useState<UpstreamKeyItem[]>([]);
  const [recentLogs, setRecentLogs] = useState<TelemetryLogItem[]>([]);
  const [activeUpstreamIds, setActiveUpstreamIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  // Tracks whether the fast poller has ever returned live data, so the slower
  // stats refresh only falls back to stats.activeUpstreamIds when it hasn't.
  const activePolledRef = useRef(false);

  // Content-stable setter: an identical poll keeps the previous array identity
  // and therefore causes no re-render.
  const applyActiveUpstreamIds = useCallback((ids: string[]) => {
    setActiveUpstreamIds((prev) => (sameIdSet(prev, ids) ? prev : ids));
  }, []);

  const [timeFilter, setTimeFilterState] = useState<TimeFilter>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("neko_dashboard_time_filter");
      if (
        saved === "Today" ||
        saved === "24h" ||
        saved === "7D" ||
        saved === "30D" ||
        saved === "All"
      )
        return saved;
    }
    return "Today";
  });

  const setTimeFilter = (filter: TimeFilter) => {
    setTimeFilterState(filter);
    try {
      localStorage.setItem("neko_dashboard_time_filter", filter);
    } catch {}
  };

  const loadAllData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        let statsUrl = "/api/telemetry/stats";
        if (timeFilter === "All") {
          statsUrl = "/api/telemetry/stats?all=true";
        } else if (timeFilter === "Today") {
          const now = new Date();
          const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
          statsUrl = `/api/telemetry/stats?since=${startOfDay}`;
        } else if (timeFilter === "7D") {
          statsUrl = `/api/telemetry/stats?hours=${24 * 7}`;
        } else if (timeFilter === "30D") {
          statsUrl = `/api/telemetry/stats?hours=${24 * 30}`;
        } else {
          statsUrl = "/api/telemetry/stats?hours=24";
        }

        // Upstreams change rarely: load them once (and on explicit reloads), not
        // on every background poll.
        const upstreamsRequest = silent
          ? Promise.resolve(null)
          : apiRequest<{ upstreams: UpstreamKeyItem[] }>("/api/upstreams").catch(() => ({
              upstreams: [],
            }));

        const [statsData, upstreamsData, logsData] = await Promise.all([
          apiRequest<TelemetryStats>(statsUrl).catch(() => null),
          upstreamsRequest,
          apiRequest<{ logs: TelemetryLogItem[] }>("/api/telemetry/logs?limit=12").catch(() => ({
            logs: [],
          })),
        ]);

        if (statsData) {
          setStats(statsData);
        }
        // Fallback only until the fast poller has delivered live data; otherwise
        // a slightly stale stats payload could clobber it every refresh.
        if (!activePolledRef.current && statsData && Array.isArray(statsData.activeUpstreamIds)) {
          applyActiveUpstreamIds(statsData.activeUpstreamIds);
        }
        if (upstreamsData?.upstreams) setUpstreams(upstreamsData.upstreams);
        if (logsData?.logs) setRecentLogs(logsData.logs);
      } catch (e) {
        console.error("Failed to load dashboard data:", e);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [timeFilter, applyActiveUpstreamIds],
  );

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // Poll only while the tab is visible; pauses automatically when hidden.
  useAutoRefresh(() => loadAllData(true), 10000);

  // Computed total cost: prefers backend estimatedCost, fallbacks gracefully to
  // calculating from modelStats or overall tokens.
  const totalCost = useMemo(() => {
    if (stats?.estimatedCost !== undefined) {
      return stats.estimatedCost;
    }
    if (stats?.modelStats && stats.modelStats.length > 0) {
      const sum = stats.modelStats.reduce((acc, m) => {
        if (m.estimatedCost !== undefined) return acc + m.estimatedCost;
        const prompt = m.promptTokens ?? Math.round((m.tokens || 0) * 0.7);
        const comp = m.completionTokens ?? Math.round((m.tokens || 0) * 0.3);
        return acc + calculateTokenCost(m.model, prompt, comp, m.cachedTokens || 0);
      }, 0);
      if (sum > 0) return sum;
    }
    if (stats && ((stats.totalPromptTokens || 0) > 0 || (stats.totalCompletionTokens || 0) > 0)) {
      return calculateTokenCost(
        "default",
        stats.totalPromptTokens || 0,
        stats.totalCompletionTokens || 0,
        stats.totalCachedTokens || 0,
      );
    }
    return 0;
  }, [stats]);

  // Single fast poller for active request routing (the only consumer of
  // /api/telemetry/active). Paused while the tab is hidden by useAutoRefresh.
  const fetchActive = useCallback(async () => {
    try {
      const res = await apiRequest<{ activeUpstreamIds: string[] }>("/api/telemetry/active");
      if (Array.isArray(res?.activeUpstreamIds)) {
        activePolledRef.current = true;
        applyActiveUpstreamIds(res.activeUpstreamIds);
      }
    } catch {
      // ignore error
    }
  }, [applyActiveUpstreamIds]);

  useEffect(() => {
    void fetchActive();
  }, [fetchActive]);

  // Adaptive cadence: poll quickly while routing is active or a request landed
  // recently, and back off when the router is idle.
  const hasRecentActivity = useMemo(() => {
    if (recentLogs.length === 0) return false;
    const latest = recentLogs.reduce((max, log) => Math.max(max, log.createdAt), 0);
    return Date.now() - latest < RECENT_ACTIVITY_WINDOW_MS;
  }, [recentLogs]);

  useAutoRefresh(
    fetchActive,
    activeUpstreamIds.length > 0 || hasRecentActivity ? ACTIVE_POLL_FAST_MS : ACTIVE_POLL_IDLE_MS,
  );

  const originUrl =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const openAiBaseUrl = `${originUrl}/v1`;
  const anthropicBaseUrl = originUrl;

  if (loading && !stats) {
    return (
      <div aria-busy="true" className="space-y-6">
        {/* Page header */}
        <div className="space-y-3">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-3 w-72" />
        </div>

        {/* Base URL bar */}
        <Skeleton className="h-16 w-full" />

        {/* KPI row */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {Array.from({ length: 5 }, (_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static decorative placeholders, never reordered.
            <div key={index} className="space-y-2 rounded-card border border-line bg-surface-1 p-4">
              <Skeleton className="h-2.5 w-2/3" />
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-2.5 w-3/4" />
            </div>
          ))}
        </div>

        {/* Topology + model distribution */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-card border border-line bg-surface-1 p-4 lg:col-span-8">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-[300px] w-full" />
            <div className="space-y-2">
              {Array.from({ length: 4 }, (_, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static decorative placeholders, never reordered.
                <Skeleton key={index} className="h-9 w-full" />
              ))}
            </div>
          </div>
          <div className="space-y-3 rounded-card border border-line bg-surface-1 p-4 lg:col-span-4">
            <Skeleton className="h-5 w-36" />
            {Array.from({ length: 5 }, (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static decorative placeholders, never reordered.
              <div key={index} className="space-y-1.5">
                <Skeleton className="h-3 w-2/3" />
                <Skeleton className="h-1.5 w-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Usage & Analytics"
        description="Monitor API usage, token consumption, and router topology."
        actions={
          <fieldset className="m-0 flex min-w-0 flex-wrap items-center gap-0.5 rounded-control border border-line bg-canvas p-0.5">
            <legend className="sr-only">Time range</legend>
            {TIME_FILTERS.map((t) => (
              <Button
                key={t}
                size="sm"
                variant={timeFilter === t ? "secondary" : "ghost"}
                aria-pressed={timeFilter === t}
                onClick={() => setTimeFilter(t)}
              >
                {t === "All" ? "All time" : t}
              </Button>
            ))}
          </fieldset>
        }
      />

      <BaseUrlBar openAiBaseUrl={openAiBaseUrl} anthropicBaseUrl={anthropicBaseUrl} />

      <MetricsCards stats={stats} timeFilter={timeFilter} totalCost={totalCost} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <RouterTopology
            upstreams={upstreams}
            activeUpstreamIds={activeUpstreamIds}
            recentLogs={recentLogs}
          />
        </div>
        <div className="lg:col-span-4">
          <ModelBreakdown stats={stats} timeFilter={timeFilter} />
        </div>
      </div>
    </div>
  );
};
