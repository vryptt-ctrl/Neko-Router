import { Activity } from "lucide-react";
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
import { Button, Skeleton } from "./ui";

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
        {/* Base URL bar */}
        <Skeleton className="h-14 w-full" />

        {/* Header + metric cards */}
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-3 w-72" />
            </div>
            <Skeleton className="h-7 w-64" />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {Array.from({ length: 5 }, (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static decorative placeholders, never reordered.
              <div key={index} className="skeuo-card p-3.5 space-y-2">
                <Skeleton className="h-2.5 w-2/3" />
                <Skeleton className="h-6 w-1/2" />
                <Skeleton className="h-2.5 w-3/4" />
              </div>
            ))}
          </div>
        </div>

        {/* Router topology canvas */}
        <div className="skeuo-card overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[460px]">
            <div className="lg:col-span-8 p-6 flex items-center justify-center">
              <Skeleton className="h-[340px] w-full max-w-md rounded-full" />
            </div>
            <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-line-subtle p-4 space-y-3">
              {Array.from({ length: 6 }, (_, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static decorative placeholders, never reordered.
                <div key={index} className="flex items-center gap-3">
                  <Skeleton className="h-7 w-7 rounded-full" />
                  <Skeleton className="h-3 flex-1" />
                  <Skeleton className="h-4 w-12" />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Model breakdown */}
        <div className="skeuo-card p-5 space-y-4">
          <Skeleton className="h-4 w-64" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {Array.from({ length: 3 }, (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static decorative placeholders, never reordered.
              <div key={index} className="skeuo-card-subtle p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-3 w-1/2" />
                  <Skeleton className="h-4 w-14" />
                </div>
                <Skeleton className="h-3 w-3/4" />
                <Skeleton className="h-2.5 w-2/3" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Base URL Bar with Instant 1-Click Copy */}
      <BaseUrlBar openAiBaseUrl={openAiBaseUrl} anthropicBaseUrl={anthropicBaseUrl} />

      {/* 2. Top Header & Metrics Banner (9Router Style) */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2">
              <Activity className="w-5 h-5 text-warning-fg" />
              <h2 className="text-xl font-bold tracking-tight text-fg">Usage & Analytics</h2>
            </div>
            <p className="text-xs text-fg-subtle">
              Monitor your API usage, token consumption, and router topology
            </p>
          </div>

          <div className="flex items-center space-x-2 self-start sm:self-auto">
            {/* Time Filter Pills (Today, 24h, 7D, 30D, All) */}
            <div className="flex items-center p-0.5 rounded-md skeuo-inset text-xs">
              {TIME_FILTERS.map((t) => (
                <Button
                  key={t}
                  size="sm"
                  variant={timeFilter === t ? "secondary" : "ghost"}
                  onClick={() => setTimeFilter(t)}
                >
                  {t === "All" ? "All Time" : t}
                </Button>
              ))}
            </div>
          </div>
        </div>

        <MetricsCards stats={stats} timeFilter={timeFilter} totalCost={totalCost} />
      </div>

      {/* 3. Main Router Visualization Canvas (Topology & Recent Requests) */}
      <RouterTopology
        upstreams={upstreams}
        activeUpstreamIds={activeUpstreamIds}
        recentLogs={recentLogs}
      />

      {/* 4. Model Breakdown Section */}
      <ModelBreakdown stats={stats} timeFilter={timeFilter} />
    </div>
  );
};
