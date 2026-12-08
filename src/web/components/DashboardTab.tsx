import {
  Activity,
  Check,
  Clock,
  Copy,
  Globe,
  Layers,
  Loader2,
  Maximize2,
  Minus,
  Plus,
  Sparkles,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  apiRequest,
  calculateTokenCost,
  formatCost,
  type TelemetryLogItem,
  type TelemetryStats,
  type UpstreamKeyItem,
} from "../lib/api";
import { GithubIcon, GoogleIcon, OpenAIIcon } from "./UpstreamKeysTab";

function formatTimeAgo(timestamp: number): string {
  const diff = Math.max(0, Date.now() - timestamp);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function getProviderTag(name: string): string {
  const clean = name.trim().toUpperCase();
  if (clean.includes("OPENAI")) return "OA";
  if (clean.includes("ANTHROPIC") || clean.includes("CLAUDE")) return "AN";
  if (clean.includes("DEEPSEEK")) return "DS";
  if (clean.includes("GROQ")) return "GQ";
  if (clean.includes("RYZUMI")) return "OP";
  if (clean.includes("OPENCODE")) return "OC";
  if (clean.includes("MIMO")) return "MM";
  if (clean.includes("GEMINI")) return "GM";
  if (clean.includes("OLLAMA")) return "OL";
  const parts = clean.split(/[\s-_]+/);
  if (parts.length >= 2) {
    return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
  }
  return clean.slice(0, 2);
}

function renderNodeIcon(node: any) {
  const n = (node.name || "").toLowerCase();
  const b = (node.baseUrl || "").toLowerCase();
  const p = (node.provider || "").toLowerCase();
  const id = (node.id || "").toLowerCase();

  // BandelBanget
  if (b.includes("bandelbanget") || n.includes("bandelbanget") || id.includes("bandelbanget")) {
    return (
      <img
        src="https://bandelbanget.xyz/favicon.ico"
        alt="BB"
        className="w-3.5 h-3.5 object-contain rounded-xs"
        onError={(e) => {
          e.currentTarget.style.display = "none";
        }}
      />
    );
  }

  // Antigravity
  if (
    b.includes("cloudcode-pa.googleapis.com") ||
    n.includes("antigravity") ||
    id === "antigravity"
  ) {
    return (
      <img
        src="https://antigravity.google/favicon.ico"
        alt="AG"
        className="w-3.5 h-3.5 object-contain rounded-xs"
        onError={(e) => {
          e.currentTarget.style.display = "none";
        }}
      />
    );
  }

  // GitHub Copilot
  if (b.includes("githubcopilot.com") || n.includes("copilot") || id === "github-copilot") {
    return <GithubIcon className="w-3.5 h-3.5 text-fg" />;
  }

  // OpenAI Codex
  if (b.includes("chatgpt.com/backend-api/codex") || n.includes("codex") || id === "openai-codex") {
    return <OpenAIIcon className="w-3.5 h-3.5 text-success-fg" />;
  }

  // OpenAI / ChatGPT
  if (
    b.includes("api.openai.com") ||
    n.includes("openai") ||
    (p === "openai" && (n.includes("gpt") || n.includes("o1") || n.includes("o3")))
  ) {
    return <OpenAIIcon className="w-3.5 h-3.5 text-success-fg" />;
  }

  // Gemini / Google
  if (b.includes("generativelanguage.googleapis.com") || n.includes("gemini")) {
    return <GoogleIcon className="w-3.5 h-3.5" />;
  }

  // DeepSeek
  if (b.includes("deepseek") || n.includes("deepseek")) {
    return (
      <img
        src="https://www.deepseek.com/favicon.ico"
        alt="DS"
        className="w-3.5 h-3.5 object-contain rounded-xs"
        onError={(e) => {
          e.currentTarget.style.display = "none";
        }}
      />
    );
  }

  // Fallback: 2-letter tag text
  return (
    <span className="text-[10px] font-mono font-bold text-fg-muted">
      {node.tag || (node.name ? node.name.slice(0, 2).toUpperCase() : "ND")}
    </span>
  );
}

export const DashboardTab: React.FC = () => {
  const [stats, setStats] = useState<TelemetryStats | null>(null);
  const [upstreams, setUpstreams] = useState<UpstreamKeyItem[]>([]);
  const [recentLogs, setRecentLogs] = useState<TelemetryLogItem[]>([]);
  const [activeUpstreamIds, setActiveUpstreamIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  // Base URL copy states
  const [copiedType, setCopiedType] = useState<"v1" | "root" | null>(null);

  // 9Router View Tabs & Filters
  const [activeSubtab, setActiveSubtabState] = useState<"overview" | "details">(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("neko_dashboard_subtab");
      if (saved === "overview" || saved === "details") return saved;
    }
    return "overview";
  });

  const setActiveSubtab = (tab: "overview" | "details") => {
    setActiveSubtabState(tab);
    try {
      localStorage.setItem("neko_dashboard_subtab", tab);
    } catch {}
  };
  const [timeFilter, setTimeFilterState] = useState<"Today" | "24h" | "7D" | "30D" | "All">(() => {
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

  const setTimeFilter = (filter: "Today" | "24h" | "7D" | "30D" | "All") => {
    setTimeFilterState(filter);
    try {
      localStorage.setItem("neko_dashboard_time_filter", filter);
    } catch {}
  };
  const [graphMetricView, setGraphMetricView] = useState<"tokens" | "cost">("tokens");

  // Router Graph Canvas Zoom & Pan
  const [zoom, setZoom] = useState(() => {
    if (typeof window !== "undefined" && window.innerWidth < 640) {
      return 0.8;
    }
    return 1;
  });
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const panRef = useRef(pan);
  panRef.current = pan;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const loadAllData = async (silent = false) => {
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
  };

  useEffect(() => {
    loadAllData();
  }, [timeFilter]);

  useEffect(() => {
    const interval = setInterval(() => loadAllData(true), 10000);
    return () => clearInterval(interval);
  }, [timeFilter]);

  // Computed total cost: prefers backend estimatedCost, fallbacks gracefully to calculating from modelStats or overall tokens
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

  const copyBaseUrl = (url: string, type: "v1" | "root") => {
    navigator.clipboard.writeText(url);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 2000);
  };

  // Zoom helpers
  const handleZoomIn = () => setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))));
  const handleZoomOut = () => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))));
  const handleResetView = () => {
    const defaultZoom = typeof window !== "undefined" && window.innerWidth < 640 ? 0.8 : 1;
    setZoom(defaultZoom);
    setPan({ x: 0, y: 0 });
  };

  // Mouse pan dragging
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPan({
      x: e.clientX - dragStartRef.current.x,
      y: e.clientY - dragStartRef.current.y,
    });
  };

  const handleMouseUp = () => setIsDragging(false);

  // Touch drag & multi-touch pinch-to-zoom handlers for mobile
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      if (!touch) return;
      setIsDragging(true);
      dragStartRef.current = {
        x: touch.clientX - panRef.current.x,
        y: touch.clientY - panRef.current.y,
      };
      pinchStartDistRef.current = null;
    } else if (e.touches.length === 2) {
      setIsDragging(false);
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      if (!t1 || !t2) return;
      pinchStartDistRef.current = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      pinchStartZoomRef.current = zoomRef.current;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 1 && isDragging) {
      const touch = e.touches[0];
      if (!touch) return;
      setPan({
        x: touch.clientX - dragStartRef.current.x,
        y: touch.clientY - dragStartRef.current.y,
      });
    } else if (e.touches.length === 2 && pinchStartDistRef.current) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      if (!t1 || !t2) return;
      const currentDist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      if (pinchStartDistRef.current > 0) {
        const factor = currentDist / pinchStartDistRef.current;
        const nextZoom = Math.min(1.8, Math.max(0.5, pinchStartZoomRef.current * factor));
        setZoom(Number(nextZoom.toFixed(2)));
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length === 0) {
      setIsDragging(false);
      pinchStartDistRef.current = null;
    } else if (e.touches.length === 1) {
      const touch = e.touches[0];
      if (!touch) return;
      dragStartRef.current = {
        x: touch.clientX - panRef.current.x,
        y: touch.clientY - panRef.current.y,
      };
      setIsDragging(true);
      pinchStartDistRef.current = null;
    }
  };

  // Global window listeners when dragging so fast movements or edge crossing don't get interrupted
  useEffect(() => {
    if (!isDragging) return;

    const onWindowMouseMove = (e: MouseEvent) => {
      setPan({
        x: e.clientX - dragStartRef.current.x,
        y: e.clientY - dragStartRef.current.y,
      });
    };

    const onWindowTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const touch = e.touches[0];
        if (!touch) return;
        setPan({
          x: touch.clientX - dragStartRef.current.x,
          y: touch.clientY - dragStartRef.current.y,
        });
      }
    };

    const onWindowRelease = () => {
      setIsDragging(false);
      pinchStartDistRef.current = null;
    };

    window.addEventListener("mousemove", onWindowMouseMove);
    window.addEventListener("mouseup", onWindowRelease);
    window.addEventListener("touchmove", onWindowTouchMove, { passive: true });
    window.addEventListener("touchend", onWindowRelease);
    window.addEventListener("touchcancel", onWindowRelease);

    return () => {
      window.removeEventListener("mousemove", onWindowMouseMove);
      window.removeEventListener("mouseup", onWindowRelease);
      window.removeEventListener("touchmove", onWindowTouchMove);
      window.removeEventListener("touchend", onWindowRelease);
      window.removeEventListener("touchcancel", onWindowRelease);
    };
  }, [isDragging]);

  // Active connected upstreams for the router graph
  const activeUpstreams = useMemo(() => {
    return upstreams.filter((u) => u.isActive !== 0);
  }, [upstreams]);

  // Dynamic layout coordinates for provider nodes relative to center (0, 0)
  // Matching 9Router graph appearance:
  const providerPositions = useMemo(() => {
    if (activeUpstreams.length === 0) {
      return [];
    }

    const count = activeUpstreams.length;
    if (count === 1) {
      return [
        {
          ...activeUpstreams[0]!,
          tag: getProviderTag(activeUpstreams[0]!.name),
          x: 0,
          y: -130,
          connected: true,
        },
      ];
    }
    if (count === 2) {
      return [
        {
          ...activeUpstreams[0]!,
          tag: getProviderTag(activeUpstreams[0]!.name),
          x: -175,
          y: -60,
          connected: true,
        },
        {
          ...activeUpstreams[1]!,
          tag: getProviderTag(activeUpstreams[1]!.name),
          x: 175,
          y: -60,
          connected: true,
        },
      ];
    }
    if (count === 3) {
      return [
        {
          ...activeUpstreams[0]!,
          tag: getProviderTag(activeUpstreams[0]!.name),
          x: 0,
          y: -130,
          connected: true,
        },
        {
          ...activeUpstreams[1]!,
          tag: getProviderTag(activeUpstreams[1]!.name),
          x: -190,
          y: 55,
          connected: true,
        },
        {
          ...activeUpstreams[2]!,
          tag: getProviderTag(activeUpstreams[2]!.name),
          x: 190,
          y: 65,
          connected: true,
        },
      ];
    }

    // Circular/elliptical distribution for 4+ providers
    const radiusX = 220;
    const radiusY = 120;
    return activeUpstreams.map((item, idx) => {
      // Offset start angle so top node is centered
      const angle = (idx / count) * 2 * Math.PI - Math.PI / 2;
      return {
        ...item,
        tag: getProviderTag(item.name),
        x: Math.round(Math.cos(angle) * radiusX),
        y: Math.round(Math.sin(angle) * radiusY),
        connected: true,
      };
    });
  }, [activeUpstreams]);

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
      <div className="skeuo-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 border border-line bg-gradient-to-r from-surface-2 via-surface-2 to-surface-2">
        <div className="flex items-center space-x-3.5">
          <div className="w-9 h-9 rounded-lg bg-warning-bg border border-warning-border flex items-center justify-center text-warning-fg shadow-sm">
            <Globe className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-xs font-semibold text-fg">Router Base URL</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-medium bg-success-bg text-success-fg border border-success-border">
                ACTIVE
              </span>
            </div>
            <div className="text-xs font-mono text-fg-subtle mt-0.5 truncate max-w-md sm:max-w-xl">
              {openAiBaseUrl}
            </div>
          </div>
        </div>

        {/* Copy Buttons for OpenAI and Anthropic */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => copyBaseUrl(openAiBaseUrl, "v1")}
            className="skeuo-btn px-3 py-1.5 rounded-md text-xs font-medium flex items-center space-x-1.5 text-fg cursor-pointer shadow-sm hover:border-warning-border"
            title="Copy OpenAI Compatible Base URL"
          >
            {copiedType === "v1" ? (
              <>
                <Check className="w-3.5 h-3.5 text-success-fg" />
                <span className="text-success-fg font-semibold">Copied OpenAI URL!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-fg-subtle" />
                <span>
                  Copy Base URL (<code className="font-mono text-[11px] text-warning-fg">/v1</code>)
                </span>
              </>
            )}
          </button>

          <button
            onClick={() => copyBaseUrl(anthropicBaseUrl, "root")}
            className="skeuo-btn px-3 py-1.5 rounded-md text-xs font-medium flex items-center space-x-1.5 text-fg cursor-pointer shadow-sm hover:border-warning-border"
            title="Copy Anthropic Base URL"
          >
            {copiedType === "root" ? (
              <>
                <Check className="w-3.5 h-3.5 text-success-fg" />
                <span className="text-success-fg font-semibold">Copied Anthropic URL!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-fg-subtle" />
                <span>Copy Root URL (Anthropic)</span>
              </>
            )}
          </button>
        </div>
      </div>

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
            {/* Time Filter Pills matching 9Router (Today, 24h, 7D, 30D, All) */}
            <div className="flex items-center p-0.5 rounded-md skeuo-inset text-xs">
              {(["Today", "24h", "7D", "30D", "All"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTimeFilter(t)}
                  className={`px-2.5 py-1 rounded transition-all font-medium cursor-pointer ${timeFilter === t ? "skeuo-btn text-fg font-semibold shadow-xs" : "text-fg-muted hover:text-fg"}`}
                >
                  {t === "All" ? "All Time" : t}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 5 Metrics Cards Grid (Exact 9Router Style) */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {/* TOTAL REQUESTS */}
          <div className="skeuo-card p-3.5">
            <div className="text-[11px] font-semibold text-fg-subtle uppercase tracking-wider flex items-center justify-between">
              <span>Total Requests</span>
              <span className="text-[9px] font-normal px-1 py-0.2 rounded bg-surface-3 text-fg-subtle">
                {timeFilter === "All" ? "all time" : timeFilter.toLowerCase()}
              </span>
            </div>
            <div className="text-2xl font-bold text-fg mt-1">
              {stats ? stats.totalRequests.toLocaleString() : "0"}
            </div>
            <div className="mt-1 text-[11px] text-success-fg flex items-center space-x-1">
              <span className="w-1.5 h-1.5 rounded-full bg-success-solid inline-block" />
              <span>{stats ? `${stats.successRequests} successful` : "0 successful"}</span>
            </div>
          </div>

          {/* TOTAL INPUT TOKENS */}
          <div className="skeuo-card p-3.5">
            <div className="text-[11px] font-semibold text-fg-subtle uppercase tracking-wider">
              Total Input Tokens
            </div>
            <div className="text-2xl font-bold text-fg mt-1">
              {stats ? stats.totalPromptTokens.toLocaleString() : "0"}
            </div>
            <div className="mt-1 text-[11px] text-fg-subtle">Inbound prompt context</div>
          </div>

          {/* CACHED TOKENS */}
          <div className="skeuo-card p-3.5 border-success-border bg-success-bg">
            <div className="text-[11px] font-semibold text-success-fg uppercase tracking-wider flex items-center space-x-1">
              <span>Cached Tokens</span>
              <Sparkles className="w-3 h-3 text-success-fg" />
            </div>
            <div className="text-2xl font-bold text-success-fg mt-1">
              {stats ? (stats.totalCachedTokens || 0).toLocaleString() : "0"}
            </div>
            <div className="mt-1 text-[11px] text-success-fg">Zero-latency cache hit</div>
          </div>

          {/* OUTPUT TOKENS */}
          <div className="skeuo-card p-3.5">
            <div className="text-[11px] font-semibold text-fg-subtle uppercase tracking-wider">
              Output Tokens
            </div>
            <div className="text-2xl font-bold text-fg mt-1">
              {stats ? stats.totalCompletionTokens.toLocaleString() : "0"}
            </div>
            <div className="mt-1 text-[11px] text-fg-subtle">Generated response</div>
          </div>

          {/* EST. COST */}
          <div className="skeuo-card p-3.5">
            <div className="text-[11px] font-semibold text-fg-subtle uppercase tracking-wider flex items-center justify-between">
              <span>Est. Cost</span>
              <span className="text-[9px] font-normal px-1 py-0.2 rounded bg-surface-3 text-fg-subtle">
                {timeFilter === "All" ? "all time" : timeFilter.toLowerCase()}
              </span>
            </div>
            <div className="text-2xl font-bold text-fg mt-1">{formatCost(totalCost)}</div>
            <div className="mt-1 text-[11px] text-fg-subtle">Estimated, not actual billing</div>
          </div>
        </div>
      </div>

      {/* 3. Main Router Visualization Canvas (9Router Topology & Recent Requests) */}
      <div className="rounded-xl border border-line bg-canvas shadow-popover overflow-hidden relative">
        {/* Top Bar inside Visualization Box */}
        <div className="p-3.5 px-4 flex items-center justify-between border-b border-line bg-subtle">
          {/* Subtab Switcher: Overview / Details */}
          <div className="flex items-center p-0.5 rounded-lg bg-surface-3 border border-line text-xs">
            <button
              onClick={() => setActiveSubtab("overview")}
              className={`px-3 py-1 rounded-md transition-all font-medium ${activeSubtab === "overview" ? "bg-surface-4 text-fg font-semibold shadow-xs" : "text-fg-subtle hover:text-fg"}`}
            >
              Overview
            </button>
            <button
              onClick={() => setActiveSubtab("details")}
              className={`px-3 py-1 rounded-md transition-all font-medium ${activeSubtab === "details" ? "bg-surface-4 text-fg font-semibold shadow-xs" : "text-fg-subtle hover:text-fg"}`}
            >
              Details
            </button>
          </div>

          <div className="flex items-center space-x-3 text-xs text-fg-subtle">
            <div className="flex items-center space-x-1.5">
              <span
                className={`w-2 h-2 rounded-full inline-block ${activeUpstreamIds.length > 0 ? "bg-success-solid animate-pulse" : "bg-surface-4"}`}
              />
              <span className="text-[11px] font-mono text-fg-muted">
                {activeUpstreamIds.length > 0
                  ? `${activeUpstreamIds.length} Active Routing`
                  : `${activeUpstreams.length} Connected Nodes (Idle)`}
              </span>
            </div>
          </div>
        </div>

        {/* Main Canvas & Recent Requests Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[460px] relative">
          {/* Left / Center: Interactive Router Node Topology Canvas */}
          <div
            className="lg:col-span-8 relative min-h-[440px] flex items-center justify-center p-6 select-none overflow-hidden cursor-grab active:cursor-grabbing touch-none"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            style={{
              backgroundImage: "radial-gradient(circle, var(--chart-grid) 1px, transparent 1px)",
              backgroundSize: "24px 24px",
              touchAction: "none",
            }}
          >
            {/* Zoom Controls (Floating on bottom left, identical to 9Router screenshot) */}
            <div
              className="absolute bottom-3 left-3 sm:bottom-4 sm:left-4 z-20 flex flex-col space-y-1 bg-surface-2 backdrop-blur-md border border-line rounded-md p-1 shadow-lg pointer-events-auto"
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={handleZoomIn}
                className="p-2 sm:p-1.5 text-fg-subtle hover:text-fg hover:bg-surface-3 rounded transition-colors"
                title="Zoom In"
              >
                <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                className="p-2 sm:p-1.5 text-fg-subtle hover:text-fg hover:bg-surface-3 rounded transition-colors"
                title="Zoom Out"
              >
                <Minus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetView}
                className="p-2 sm:p-1.5 text-fg-subtle hover:text-fg hover:bg-surface-3 rounded transition-colors"
                title="Reset View"
              >
                <Maximize2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            </div>

            {/* Transformable Canvas Stage: Origin (0,0) is anchored at exact 50% / 50% center of the canvas */}
            <div
              className={`absolute left-1/2 top-1/2 ${isDragging ? "transition-none" : "transition-transform duration-150 ease-out"}`}
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: "0 0",
              }}
            >
              {/* Dynamic SVG Curves: connects center node (0,0) to active upstream nodes */}
              {providerPositions.length > 0 && (
                <svg className="absolute left-0 top-0 overflow-visible pointer-events-none z-0">
                  {providerPositions.map((node) => {
                    // Strictly only connect to the node if a request is actively routing through it
                    const isNodeActive = activeUpstreamIds.includes(node.id);
                    if (!isNodeActive) return null;

                    const startX = 0;
                    const startY = 0;
                    const targetX = node.x;
                    const targetY = node.y;

                    const midY = (startY + targetY) / 2;
                    const d = `M ${startX} ${startY} C ${startX} ${midY}, ${targetX} ${midY}, ${targetX} ${targetY}`;

                    return (
                      <g key={node.id}>
                        <path
                          d={d}
                          fill="none"
                          stroke="var(--chart-7)"
                          strokeWidth="2"
                          strokeOpacity="0.35"
                        />
                        <path
                          d={d}
                          fill="none"
                          stroke="var(--chart-7)"
                          strokeWidth="2.5"
                          className="router-flow-active"
                        />
                      </g>
                    );
                  })}
                </svg>
              )}

              {/* Center Core Node: NekoRouter (Placed dead center at 0,0) */}
              <div
                className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
                style={{ left: "0px", top: "0px" }}
              >
                <div
                  className={`px-4 py-2 rounded-lg bg-surface-2 border transition-all ${activeUpstreamIds.length > 0 ? "border-warning-border shadow-[0_0_24px_var(--warning-border)]" : "border-line shadow-popover"} flex items-center space-x-2.5 hover:scale-105`}
                >
                  <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 overflow-hidden bg-surface-3 border border-line shadow-xs">
                    <img
                      src="/android-chrome-192x192.png"
                      alt="Neko-Router"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <span className="font-semibold text-xs text-fg tracking-wide">NekoRouter</span>
                    <span
                      className={`w-2 h-2 rounded-full inline-block transition-colors ${activeUpstreamIds.length > 0 ? "bg-success-solid animate-pulse" : "bg-surface-4"}`}
                    />
                  </div>
                </div>
              </div>

              {/* Clean message when no providers are configured */}
              {activeUpstreams.length === 0 && (
                <div
                  className="absolute z-10 -translate-x-1/2 text-center pointer-events-none"
                  style={{ left: "0px", top: "45px" }}
                >
                  <span className="text-[11px] text-fg-muted font-mono whitespace-nowrap">
                    No upstream providers connected yet
                  </span>
                </div>
              )}

              {/* Surrounding Connected Upstream Nodes (Symmetrically placed around 0,0) */}
              {providerPositions.map((node) => {
                const isNodeActive = activeUpstreamIds.includes(node.id);
                return (
                  <div
                    key={node.id}
                    className="absolute z-10 -translate-x-1/2 -translate-y-1/2 transition-transform hover:scale-105"
                    style={{
                      left: `${node.x}px`,
                      top: `${node.y}px`,
                    }}
                  >
                    <div
                      className={`px-3 py-1.5 rounded-lg bg-surface-3 transition-all flex items-center space-x-2.5 ${isNodeActive ? "border border-warning-border shadow-[0_0_18px_var(--warning-border)] ring-1 ring-ring" : "border border-line hover:border-line shadow-popover"}`}
                    >
                      <div className="w-5 h-5 rounded flex items-center justify-center shrink-0 overflow-hidden bg-surface-3 border border-line shadow-xs">
                        {renderNodeIcon(node)}
                      </div>
                      <span className="text-xs font-medium text-fg whitespace-nowrap">
                        {node.name}
                      </span>
                      <span
                        className={`w-1.5 h-1.5 rounded-full inline-block transition-colors ${isNodeActive ? "bg-success-solid animate-pulse" : "bg-surface-4"}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: RECENT REQUESTS Panel (Exact 9Router Style) */}
          <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-line bg-canvas p-4 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <span className="text-[11px] font-bold tracking-wider text-fg-subtle uppercase">
                Recent Requests
              </span>
              <span className="text-[10px] text-fg-muted font-mono">
                {recentLogs.length} logged
              </span>
            </div>

            {/* Table Header: Model | In / Out | When */}
            <div className="grid grid-cols-12 text-[11px] text-fg-muted font-medium px-2 py-1.5 border-b border-line">
              <span className="col-span-5">Model</span>
              <span className="col-span-4 text-right">
                {graphMetricView === "cost" ? "Est. Cost" : "In / Out"}
              </span>
              <span className="col-span-3 text-right">When</span>
            </div>

            {/* Request Rows */}
            <div className="flex-1 overflow-y-auto space-y-1 mt-1 pr-1 max-h-[360px]">
              {recentLogs.length === 0 ? (
                <div className="py-12 text-center text-xs text-fg-muted">
                  <Clock className="w-5 h-5 text-fg-muted mx-auto mb-2" />
                  <span>No recent requests logged yet</span>
                  <p className="mt-1 text-[11px] text-fg-muted">
                    Requests sent through your client key will appear here live.
                  </p>
                </div>
              ) : (
                recentLogs.map((log) => {
                  const isOk = log.statusCode >= 200 && log.statusCode < 300;
                  const logCost = calculateTokenCost(
                    log.model,
                    log.promptTokens,
                    log.completionTokens,
                    log.cachedTokens,
                  );

                  return (
                    <div
                      key={log.id}
                      className="grid grid-cols-12 items-center px-2 py-2 rounded text-xs hover:bg-surface-3 transition-colors"
                    >
                      {/* Model with status dot */}
                      <div className="col-span-5 flex items-center space-x-1.5 truncate">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${isOk ? "bg-success-solid" : "bg-danger-solid"}`}
                        />
                        <span
                          className="font-mono text-[11px] text-fg-muted truncate"
                          title={log.model}
                        >
                          {log.model}
                        </span>
                      </div>

                      {/* Tokens or Cost */}
                      <div className="col-span-4 text-right font-mono text-[11px]">
                        {graphMetricView === "cost" ? (
                          <span className="text-success-fg font-semibold">
                            {formatCost(logCost)}
                          </span>
                        ) : (
                          <>
                            <span className="text-fg-muted">
                              {log.promptTokens.toLocaleString()}
                            </span>
                            <span className="text-success-fg mx-0.5">↑</span>
                            <span className="text-fg-subtle">
                              {log.completionTokens.toLocaleString()}
                            </span>
                            <span className="text-info-fg ml-0.5">↓</span>
                          </>
                        )}
                      </div>

                      {/* When */}
                      <div className="col-span-3 text-right text-[11px] text-fg-muted truncate">
                        {formatTimeAgo(log.createdAt)}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Bottom Bar: Metric Filter Toggles (Tokens / Cost) */}
        <div className="p-3 px-4 border-t border-line bg-subtle flex items-center justify-between">
          <div className="flex items-center space-x-1 p-0.5 rounded-md bg-surface-3 border border-line text-xs">
            <button
              onClick={() => setGraphMetricView("tokens")}
              className={`px-3 py-1 rounded transition-all font-medium ${graphMetricView === "tokens" ? "bg-warning-solid text-fg-inverse font-semibold shadow-xs" : "text-fg-subtle hover:text-fg"}`}
            >
              Tokens
            </button>
            <button
              onClick={() => setGraphMetricView("cost")}
              className={`px-3 py-1 rounded transition-all font-medium ${graphMetricView === "cost" ? "bg-warning-solid text-fg-inverse font-semibold shadow-xs" : "text-fg-subtle hover:text-fg"}`}
            >
              Cost
            </button>
          </div>

          <div className="text-[11px] text-fg-muted hidden sm:block">
            Real-time topology passthrough with zero buffering
          </div>
          <div className="text-[10px] text-fg-muted sm:hidden">
            Drag to pan canvas • Pinch to zoom
          </div>
        </div>
      </div>

      {/* 4. Model Breakdown Section */}
      {stats && stats.modelStats && stats.modelStats.length > 0 && (
        <div className="skeuo-card p-5">
          <h3 className="text-sm font-semibold text-fg mb-3 flex items-center space-x-2">
            <Layers className="w-4 h-4 text-fg-muted" />
            <span>
              Active Model Distribution ({timeFilter === "All" ? "All Time" : timeFilter})
            </span>
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {stats.modelStats.map((m, idx) => (
              <div key={idx} className="skeuo-card-subtle p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-fg truncate">
                    {m.model}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded uppercase font-semibold bg-surface-3 text-fg-muted border border-line">
                    {m.provider}
                  </span>
                </div>
                <div className="flex items-center justify-between mt-2.5 text-xs text-fg-subtle">
                  <span>{m.requests} requests</span>
                  <div className="text-right font-mono">
                    <span className="font-medium text-fg">{m.tokens.toLocaleString()} tok</span>
                    {(() => {
                      const cost =
                        m.estimatedCost !== undefined && m.estimatedCost > 0
                          ? m.estimatedCost
                          : calculateTokenCost(
                              m.model,
                              m.promptTokens ?? Math.round((m.tokens || 0) * 0.7),
                              m.completionTokens ?? Math.round((m.tokens || 0) * 0.3),
                              m.cachedTokens || 0,
                            );
                      return cost > 0 ? (
                        <span className="text-[11px] text-success-fg ml-1.5 font-semibold">
                          ({formatCost(cost)})
                        </span>
                      ) : null;
                    })()}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
