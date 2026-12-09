import { Activity, Loader2 } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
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

const TIME_FILTERS: TimeFilter[] = ["Today", "24h", "7D", "30D", "All"];

export const DashboardTab: React.FC = () => {
  const [stats, setStats] = useState<TelemetryStats | null>(null);
  const [upstreams, setUpstreams] = useState<UpstreamKeyItem[]>([]);
  const [recentLogs, setRecentLogs] = useState<TelemetryLogItem[]>([]);
  const [activeUpstreamIds, setActiveUpstreamIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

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

        const [statsData, upstreamsData, logsData, activeData] = await Promise.all([
          apiRequest<TelemetryStats>(statsUrl).catch(() => null),
          apiRequest<{ upstreams: UpstreamKeyItem[] }>("/api/upstreams").catch(() => ({
            upstreams: [],
          })),
          apiRequest<{ logs: TelemetryLogItem[] }>("/api/telemetry/logs?limit=12").catch(() => ({
            logs: [],
          })),
          apiRequest<{ activeUpstreamIds: string[] }>("/api/telemetry/active").catch(() => null),
        ]);

        if (statsData) {
          setStats(statsData);
        }
        if (activeData && Array.isArray(activeData.activeUpstreamIds)) {
          setActiveUpstreamIds(activeData.activeUpstreamIds);
        } else if (statsData && Array.isArray(statsData.activeUpstreamIds)) {
          setActiveUpstreamIds(statsData.activeUpstreamIds);
        }
        if (upstreamsData?.upstreams) setUpstreams(upstreamsData.upstreams);
        if (logsData?.logs) setRecentLogs(logsData.logs);
      } catch (e) {
        console.error("Failed to load dashboard data:", e);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [timeFilter],
  );

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  useEffect(() => {
    const interval = setInterval(() => loadAllData(true), 10000);
    return () => clearInterval(interval);
  }, [loadAllData]);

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

  // Fast real-time polling for active request routing animations (every 1.2s)
  useEffect(() => {
    let mounted = true;
    const fetchActive = async () => {
      try {
        const res = await apiRequest<{ activeUpstreamIds: string[] }>("/api/telemetry/active");
        if (mounted && Array.isArray(res?.activeUpstreamIds)) {
          setActiveUpstreamIds(res.activeUpstreamIds);
        }
      } catch {
        // ignore error
      }
    };

    fetchActive();
    const activeInterval = setInterval(fetchActive, 1200);
    return () => {
      mounted = false;
      clearInterval(activeInterval);
    };
  }, []);

  const originUrl =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
  const openAiBaseUrl = `${originUrl}/v1`;
  const anthropicBaseUrl = originUrl;

  if (loading && !stats) {
    return (
      <div className="flex items-center justify-center py-24 text-fg-subtle">
        <Loader2 className="w-8 h-8 animate-spin" />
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
                <button
                  key={t}
                  type="button"
                  onClick={() => setTimeFilter(t)}
                  className={`px-2.5 py-1 rounded transition-all font-medium cursor-pointer ${timeFilter === t ? "skeuo-btn text-fg font-semibold shadow-xs" : "text-fg-muted hover:text-fg"}`}
                >
                  {t === "All" ? "All Time" : t}
                </button>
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
