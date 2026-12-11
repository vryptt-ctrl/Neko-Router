import { Clock, Maximize2, Minus, Plus } from "lucide-react";
import type React from "react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Card, EmptyState, IconButton } from "../../components/ui";
import {
  calculateTokenCost,
  formatCost,
  type TelemetryLogItem,
  type UpstreamKeyItem,
} from "../../lib/api";
import { GithubIcon, GoogleIcon, OpenAIIcon } from "../providers/icons";
import { formatTimeAgo, getProviderTag } from "./utils";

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
        width={14}
        height={14}
        loading="lazy"
        decoding="async"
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
        width={14}
        height={14}
        loading="lazy"
        decoding="async"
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
        width={14}
        height={14}
        loading="lazy"
        decoding="async"
        className="w-3.5 h-3.5 object-contain rounded-xs"
        onError={(e) => {
          e.currentTarget.style.display = "none";
        }}
      />
    );
  }

  // Fallback: 2-letter tag text
  return (
    <span className="font-mono text-micro font-bold text-fg-muted">
      {node.tag || (node.name ? node.name.slice(0, 2).toUpperCase() : "ND")}
    </span>
  );
}

type ProviderPosition = UpstreamKeyItem & {
  tag: string;
  x: number;
  y: number;
  connected: boolean;
};

interface ProviderNodeProps {
  node: ProviderPosition;
  isActive: boolean;
}

const ProviderNode = memo(function ProviderNode({ node, isActive }: ProviderNodeProps) {
  return (
    <div
      className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
      style={{
        left: `${node.x}px`,
        top: `${node.y}px`,
      }}
    >
      <div
        className={`flex items-center gap-2 rounded-control border bg-surface-2 px-2.5 py-1.5 transition-colors ${
          isActive ? "border-line-strong" : "border-line hover:border-line-strong"
        }`}
      >
        <div className="flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded border border-line bg-surface-3">
          {renderNodeIcon(node)}
        </div>
        <span className="whitespace-nowrap text-meta font-medium text-fg">{node.name}</span>
        <span
          aria-hidden="true"
          className={`inline-block h-1.5 w-1.5 rounded-full transition-colors ${
            isActive ? "animate-pulse bg-success-solid" : "bg-surface-4"
          }`}
        />
      </div>
    </div>
  );
});

const FlowPath = memo(function FlowPath({ d }: { d: string }) {
  return (
    <g>
      <path d={d} fill="none" stroke="var(--chart-1)" strokeWidth="1.5" strokeOpacity="0.3" />
      <path
        d={d}
        fill="none"
        stroke="var(--chart-1)"
        strokeWidth="2"
        className="router-flow-active"
      />
    </g>
  );
});

interface TopologyCanvasProps {
  upstreams: UpstreamKeyItem[];
  activeUpstreamIds: string[];
}

const TopologyCanvas = memo(function TopologyCanvas({
  upstreams,
  activeUpstreamIds,
}: TopologyCanvasProps) {
  // Zoom & pan: live values live in refs and are written straight to the stage
  // element during gestures. React state only holds committed values.
  const [zoom, setZoom] = useState(() => {
    if (typeof window !== "undefined" && window.innerWidth < 640) {
      return 0.8;
    }
    return 1;
  });
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isPinching, setIsPinching] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const panRef = useRef(pan);
  const zoomRef = useRef(zoom);
  const draggingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);

  const applyTransform = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.style.transform = `translate(${panRef.current.x}px, ${panRef.current.y}px) scale(${zoomRef.current})`;
  }, []);

  // Re-apply the live transform after any render so concurrent re-renders can
  // never snap the stage back to stale state mid-gesture.
  useLayoutEffect(() => {
    applyTransform();
  });

  const updatePan = useCallback(
    (x: number, y: number) => {
      panRef.current = { x, y };
      applyTransform();
    },
    [applyTransform],
  );

  const updateZoom = useCallback(
    (next: number) => {
      zoomRef.current = next;
      applyTransform();
    },
    [applyTransform],
  );

  const commitTransform = useCallback(() => {
    setPan(panRef.current);
    setZoom(zoomRef.current);
  }, []);

  const beginDrag = useCallback((clientX: number, clientY: number) => {
    draggingRef.current = true;
    setIsDragging(true);
    dragStartRef.current = {
      x: clientX - panRef.current.x,
      y: clientY - panRef.current.y,
    };
  }, []);

  // Zoom helpers (buttons/reset commit straight to state)
  const handleZoomIn = () => {
    const next = Math.min(1.8, Number((zoomRef.current + 0.15).toFixed(2)));
    updateZoom(next);
    setZoom(next);
  };
  const handleZoomOut = () => {
    const next = Math.max(0.5, Number((zoomRef.current - 0.15).toFixed(2)));
    updateZoom(next);
    setZoom(next);
  };
  const handleResetView = () => {
    const defaultZoom = typeof window !== "undefined" && window.innerWidth < 640 ? 0.8 : 1;
    panRef.current = { x: 0, y: 0 };
    zoomRef.current = defaultZoom;
    applyTransform();
    setPan({ x: 0, y: 0 });
    setZoom(defaultZoom);
  };

  // Mouse pan dragging
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    beginDrag(e.clientX, e.clientY);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!draggingRef.current) return;
    updatePan(e.clientX - dragStartRef.current.x, e.clientY - dragStartRef.current.y);
  };

  const handleMouseUp = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);
    commitTransform();
  };

  // Touch drag & multi-touch pinch-to-zoom handlers for mobile
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      if (!touch) return;
      beginDrag(touch.clientX, touch.clientY);
      pinchStartDistRef.current = null;
    } else if (e.touches.length === 2) {
      draggingRef.current = false;
      setIsDragging(false);
      setIsPinching(true);
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      if (!t1 || !t2) return;
      pinchStartDistRef.current = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      pinchStartZoomRef.current = zoomRef.current;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 1 && draggingRef.current) {
      const touch = e.touches[0];
      if (!touch) return;
      updatePan(touch.clientX - dragStartRef.current.x, touch.clientY - dragStartRef.current.y);
    } else if (e.touches.length === 2 && pinchStartDistRef.current) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      if (!t1 || !t2) return;
      const currentDist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      if (pinchStartDistRef.current > 0) {
        const factor = currentDist / pinchStartDistRef.current;
        const nextZoom = Math.min(1.8, Math.max(0.5, pinchStartZoomRef.current * factor));
        updateZoom(Number(nextZoom.toFixed(2)));
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length === 0) {
      draggingRef.current = false;
      setIsDragging(false);
      setIsPinching(false);
      pinchStartDistRef.current = null;
      commitTransform();
    } else if (e.touches.length === 1) {
      const touch = e.touches[0];
      if (!touch) return;
      dragStartRef.current = {
        x: touch.clientX - panRef.current.x,
        y: touch.clientY - panRef.current.y,
      };
      draggingRef.current = true;
      setIsDragging(true);
      setIsPinching(false);
      pinchStartDistRef.current = null;
      commitTransform();
    }
  };

  // Global window listeners when dragging so fast movements or edge crossing don't get interrupted
  useEffect(() => {
    if (!isDragging) return;

    const onWindowMouseMove = (e: MouseEvent) => {
      updatePan(e.clientX - dragStartRef.current.x, e.clientY - dragStartRef.current.y);
    };

    const onWindowTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        const touch = e.touches[0];
        if (!touch) return;
        updatePan(touch.clientX - dragStartRef.current.x, touch.clientY - dragStartRef.current.y);
      }
    };

    const onWindowRelease = () => {
      draggingRef.current = false;
      setIsDragging(false);
      pinchStartDistRef.current = null;
      commitTransform();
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
  }, [isDragging, updatePan, commitTransform]);

  // Active connected upstreams for the router graph
  const activeUpstreams = useMemo(() => {
    return upstreams.filter((u) => u.isActive !== 0);
  }, [upstreams]);

  const activeIdSet = useMemo(() => new Set(activeUpstreamIds), [activeUpstreamIds]);

  // Dynamic layout coordinates for provider nodes relative to center (0, 0)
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

  const isRouting = activeUpstreamIds.length > 0;

  return (
    <div
      className="relative flex min-h-[340px] flex-1 cursor-grab touch-none select-none items-center justify-center overflow-hidden bg-canvas p-6 active:cursor-grabbing"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onKeyDown={(e) => {
        if (e.key === "Escape") handleResetView();
      }}
      role="application"
      aria-label="Router topology canvas"
      tabIndex={-1}
      style={{ touchAction: "none" }}
    >
      {/* Zoom controls */}
      <div
        className="pointer-events-auto absolute bottom-3 left-3 z-20 flex flex-col gap-1 rounded-control border border-line bg-surface-2 p-1 sm:bottom-4 sm:left-4"
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        role="toolbar"
        aria-label="Zoom controls"
      >
        <IconButton
          label="Zoom In"
          variant="ghost"
          size="sm"
          icon={<Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />}
          onClick={handleZoomIn}
        />
        <IconButton
          label="Zoom Out"
          variant="ghost"
          size="sm"
          icon={<Minus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />}
          onClick={handleZoomOut}
        />
        <IconButton
          label="Reset View"
          variant="ghost"
          size="sm"
          icon={<Maximize2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />}
          onClick={handleResetView}
        />
      </div>

      {/* Transformable Canvas Stage: Origin (0,0) is anchored at exact 50% / 50% center of the canvas */}
      <div
        ref={stageRef}
        className={`absolute left-1/2 top-1/2 ${
          isDragging || isPinching
            ? "transition-none"
            : "transition-transform duration-150 ease-out"
        }`}
        style={{ transformOrigin: "0 0" }}
      >
        {/* Dynamic SVG Curves: connects center node (0,0) to active upstream nodes */}
        {providerPositions.length > 0 && (
          <svg
            aria-hidden="true"
            className="absolute left-0 top-0 overflow-visible pointer-events-none z-0"
          >
            {providerPositions.map((node) => {
              // Strictly only connect to the node if a request is actively routing through it
              if (!activeIdSet.has(node.id)) return null;

              const startX = 0;
              const startY = 0;
              const targetX = node.x;
              const targetY = node.y;

              const midY = (startY + targetY) / 2;
              const d = `M ${startX} ${startY} C ${startX} ${midY}, ${targetX} ${midY}, ${targetX} ${targetY}`;

              return <FlowPath key={node.id} d={d} />;
            })}
          </svg>
        )}

        {/* Center Core Node: NekoRouter (Placed dead center at 0,0) */}
        <div
          className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
          style={{ left: "0px", top: "0px" }}
        >
          <div
            className={`flex items-center gap-2.5 rounded-control border bg-surface-2 px-3.5 py-2 transition-colors ${
              isRouting ? "border-line-strong" : "border-line"
            }`}
          >
            <div className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-control border border-line bg-surface-3">
              <img
                src="/favicon-32x32.png"
                alt="Neko-Router"
                width={32}
                height={32}
                decoding="async"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-meta font-semibold tracking-wide text-fg">NekoRouter</span>
              <span
                aria-hidden="true"
                className={`inline-block h-2 w-2 rounded-full transition-colors ${
                  isRouting ? "animate-pulse bg-success-solid" : "bg-surface-4"
                }`}
              />
            </div>
          </div>
        </div>

        {/* Clean message when no providers are configured */}
        {activeUpstreams.length === 0 && (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 text-center"
            style={{ left: "0px", top: "45px" }}
          >
            <span className="whitespace-nowrap font-mono text-micro text-fg-muted">
              No upstream providers connected yet
            </span>
          </div>
        )}

        {/* Surrounding Connected Upstream Nodes (Symmetrically placed around 0,0) */}
        {providerPositions.map((node) => (
          <ProviderNode key={node.id} node={node} isActive={activeIdSet.has(node.id)} />
        ))}
      </div>
    </div>
  );
});

interface RecentRequestsPanelProps {
  recentLogs: TelemetryLogItem[];
  graphMetricView: "tokens" | "cost";
}

const RecentRequestsPanel = memo(function RecentRequestsPanel({
  recentLogs,
  graphMetricView,
}: RecentRequestsPanelProps) {
  // Precompute per-row derived values once per logs update instead of on every
  // unrelated re-render (e.g. metric toggle, parent refresh).
  const rows = useMemo(
    () =>
      recentLogs.map((log) => ({
        id: log.id,
        model: log.model,
        isOk: log.statusCode >= 200 && log.statusCode < 300,
        promptTokens: log.promptTokens,
        completionTokens: log.completionTokens,
        createdAt: log.createdAt,
        cost: calculateTokenCost(
          log.model,
          log.promptTokens,
          log.completionTokens,
          log.cachedTokens,
        ),
      })),
    [recentLogs],
  );

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-2 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Clock aria-hidden="true" className="h-3.5 w-3.5 text-fg-subtle" />
          <h3 className="text-body-sm font-semibold text-fg">Recent activity</h3>
        </div>
        <span className="font-mono text-micro tabular-nums text-fg-subtle">
          {recentLogs.length} logged
        </span>
      </div>

      {/* Column labels: Model | In / Out | When */}
      <div className="grid grid-cols-12 border-y border-line bg-subtle px-4 py-1.5 text-micro uppercase tracking-wider text-fg-subtle">
        <span className="col-span-6">Model</span>
        <span className="col-span-3 text-right">
          {graphMetricView === "cost" ? "Est. cost" : "In / Out"}
        </span>
        <span className="col-span-3 text-right">When</span>
      </div>

      {/* Request rows */}
      <div className="max-h-[264px] flex-1 divide-y divide-line-subtle overflow-y-auto">
        {rows.length === 0 ? (
          <EmptyState
            icon={<Clock className="h-5 w-5" />}
            title="No recent requests"
            description="Requests sent through your client key will appear here live."
          />
        ) : (
          rows.map((row) => (
            <div
              key={row.id}
              className="grid min-h-11 grid-cols-12 items-center px-4 py-2 text-meta transition-colors hover:bg-surface-2"
            >
              {/* Status dot + model id */}
              <div className="col-span-6 flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${row.isOk ? "bg-success-solid" : "bg-danger-solid"}`}
                />
                <span
                  className="truncate font-mono text-micro text-fg-muted"
                  title={`${row.model} · ${row.id}`}
                >
                  {row.model}
                </span>
              </div>

              {/* Tokens or cost */}
              <div className="col-span-3 text-right font-mono text-micro tabular-nums">
                {graphMetricView === "cost" ? (
                  <span className="text-fg">{formatCost(row.cost)}</span>
                ) : (
                  <span className="text-fg-muted">
                    {row.promptTokens.toLocaleString()}
                    <span className="mx-1 text-fg-disabled">/</span>
                    <span className="text-fg-subtle">{row.completionTokens.toLocaleString()}</span>
                  </span>
                )}
              </div>

              {/* When */}
              <div className="col-span-3 truncate text-right font-mono text-micro tabular-nums text-fg-subtle">
                {formatTimeAgo(row.createdAt)}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
});

interface RouterTopologyProps {
  upstreams: UpstreamKeyItem[];
  activeUpstreamIds: string[];
  recentLogs: TelemetryLogItem[];
}

export const RouterTopology = memo(function RouterTopology({
  upstreams,
  activeUpstreamIds,
  recentLogs,
}: RouterTopologyProps) {
  // Overview / Details subtab (persisted)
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

  const [graphMetricView, setGraphMetricView] = useState<"tokens" | "cost">("tokens");

  const connectedCount = useMemo(
    () => upstreams.filter((u) => u.isActive !== 0).length,
    [upstreams],
  );

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      {/* Header: view switcher + live routing state */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-body-sm font-semibold text-fg">Router topology</h2>
          <fieldset className="m-0 flex min-w-0 items-center gap-0.5 rounded-control border border-line bg-canvas p-0.5">
            <legend className="sr-only">Topology view</legend>
            <Button
              size="sm"
              variant={activeSubtab === "overview" ? "secondary" : "ghost"}
              aria-pressed={activeSubtab === "overview"}
              onClick={() => setActiveSubtab("overview")}
            >
              Overview
            </Button>
            <Button
              size="sm"
              variant={activeSubtab === "details" ? "secondary" : "ghost"}
              aria-pressed={activeSubtab === "details"}
              onClick={() => setActiveSubtab("details")}
            >
              Details
            </Button>
          </fieldset>
        </div>

        <div className="flex items-center gap-1.5 text-micro text-fg-subtle">
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${
              activeUpstreamIds.length > 0 ? "animate-pulse bg-success-solid" : "bg-surface-4"
            }`}
          />
          <span className="font-mono tabular-nums">
            {activeUpstreamIds.length > 0
              ? `${activeUpstreamIds.length} active`
              : `${connectedCount} connected`}
          </span>
          <span>{activeUpstreamIds.length > 0 ? "routing" : "idle"}</span>
        </div>
      </div>

      {/* Interactive router node canvas */}
      <TopologyCanvas upstreams={upstreams} activeUpstreamIds={activeUpstreamIds} />

      {/* Recent activity */}
      <div className="border-t border-line">
        <RecentRequestsPanel recentLogs={recentLogs} graphMetricView={graphMetricView} />
      </div>

      {/* Footer: metric switch for the activity list */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-subtle px-4 py-2">
        <fieldset className="m-0 flex min-w-0 items-center gap-0.5 rounded-control border border-line bg-canvas p-0.5">
          <legend className="sr-only">Recent activity metric</legend>
          <Button
            size="sm"
            variant={graphMetricView === "tokens" ? "secondary" : "ghost"}
            aria-pressed={graphMetricView === "tokens"}
            onClick={() => setGraphMetricView("tokens")}
          >
            Tokens
          </Button>
          <Button
            size="sm"
            variant={graphMetricView === "cost" ? "secondary" : "ghost"}
            aria-pressed={graphMetricView === "cost"}
            onClick={() => setGraphMetricView("cost")}
          >
            Cost
          </Button>
        </fieldset>

        <div className="hidden text-micro text-fg-subtle sm:block">
          Real-time topology passthrough with zero buffering
        </div>
        <div className="text-micro text-fg-subtle sm:hidden">
          Drag to pan canvas • Pinch to zoom
        </div>
      </div>
    </Card>
  );
});
