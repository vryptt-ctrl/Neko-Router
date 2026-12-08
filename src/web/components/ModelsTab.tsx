import {
  Activity,
  AlertTriangle,
  Boxes,
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Eye,
  Gauge,
  Hash,
  KeyRound,
  Layers,
  Loader2,
  Search,
  ShieldCheck,
  Shuffle,
  Wrench,
  Zap,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import {
  apiRequest,
  type ClientKeyItem,
  type RouterModelItem,
  type RouterModelsResponse,
} from "../lib/api";

function formatCompact(value: number | undefined | null): string {
  const n = Number(value || 0);
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n < 1_000) return String(n);
  if (n < 1_000_000) return `${(n / 1_000).toFixed(n < 10_000 ? 2 : 1)}K`;
  if (n < 1_000_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  return `${(n / 1_000_000_000).toFixed(2)}B`;
}

function formatContext(value: number | undefined | null): string {
  const n = Number(value || 0);
  if (!n) return "—";
  if (n >= 1_000_000) return `${parseFloat((n / 1_000_000).toFixed(1))}M`;
  if (n >= 1_000) return `${parseFloat((n / 1_000).toFixed(1))}K`;
  return String(n);
}

function formatTimeAgo(timestamp: number | null | undefined): string {
  if (!timestamp) return "never";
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

const STATUS_STYLES: Record<string, string> = {
  operational: "bg-success-bg text-success-fg border-success-border",
  degraded: "bg-warning-bg text-warning-fg border-warning-border",
  offline: "bg-danger-bg text-danger-fg border-danger-border",
  idle: "bg-surface-4 text-fg-subtle border-line-strong",
};

const STATUS_DOT: Record<string, string> = {
  operational: "bg-success-solid",
  degraded: "bg-warning-solid",
  offline: "bg-danger-solid",
  idle: "bg-surface-4",
};

function CapabilityBadges({ model }: { model: RouterModelItem }) {
  const caps = model.capabilities || {};
  const badges: { label: string; icon: React.ReactNode; className: string }[] = [];

  if (caps.vision) {
    badges.push({
      label: "vision",
      icon: <Eye className="w-3 h-3" />,
      className: "bg-info-bg text-info-fg border-info-border",
    });
  }
  if (caps.reasoning) {
    badges.push({
      label: "reasoning",
      icon: <Brain className="w-3 h-3" />,
      className: "bg-brand-subtle text-brand-300 border-brand-500",
    });
  }
  if (caps.tools || caps.function_calling) {
    badges.push({
      label: "tools",
      icon: <Wrench className="w-3 h-3" />,
      className: "bg-brand-subtle text-brand-300 border-brand-500",
    });
  }
  if (caps.embeddings) {
    badges.push({
      label: "embeddings",
      icon: <Layers className="w-3 h-3" />,
      className: "bg-success-bg text-success-fg border-success-border",
    });
  }

  if (badges.length === 0) {
    return <span className="text-[11px] text-fg-muted">{model.type || "chat"}</span>;
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {badges.map((badge) => (
        <span
          key={badge.label}
          className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded border text-[10px] font-medium ${badge.className}`}
        >
          {badge.icon}
          <span>{badge.label}</span>
        </span>
      ))}
    </div>
  );
}

function StatCard({
  label,
  value,
  hint,
  icon,
  accent,
}: {
  label: string;
  value: string;
  hint: string;
  icon: React.ReactNode;
  accent: string;
}) {
  return (
    <div className="skeuo-card p-3.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold tracking-wider uppercase text-fg-muted">
          {label}
        </span>
        <span className={`p-1.5 rounded-md ${accent}`}>{icon}</span>
      </div>
      <div className="mt-1.5 text-xl font-bold tracking-tight text-fg">{value}</div>
      <div className="text-[10px] text-fg-subtle mt-0.5">{hint}</div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold capitalize ${STATUS_STYLES[status] || STATUS_STYLES.idle}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[status] || STATUS_DOT.idle}`} />
      <span>{status}</span>
    </span>
  );
}

function ModelsEmptyState({
  hasNoProviders,
  hasModels,
}: {
  hasNoProviders: boolean;
  hasModels: boolean;
}) {
  return (
    <>
      <Boxes className="w-8 h-8 mx-auto mb-2 opacity-40" />
      <p className="font-medium text-fg-muted">
        {hasNoProviders ? "No providers enabled for this key" : "No models found"}
      </p>
      <p className="text-[11px] text-fg-subtle mt-1 max-w-md mx-auto">
        {hasNoProviders
          ? "This client key has no upstream providers enabled, so it cannot access any model. Open Client Access Keys → provider permissions to enable at least one provider."
          : hasModels
            ? "No enabled models were found on the active upstream providers. Enable models in Upstream Providers first."
            : "Try clearing the search query or switching the provider filter."}
      </p>
    </>
  );
}

function ModelDetails({ model }: { model: RouterModelItem }) {
  const stats = model.summary_24h;
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[11px]">
      <div className="space-y-1.5">
        <div className="text-[10px] font-bold tracking-wider uppercase text-fg-muted">
          Model Information
        </div>
        <p className="text-fg-muted">{model.description || "No description available."}</p>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1">
          <span className="text-fg-muted">Router ID</span>
          <code className="font-mono text-fg break-all">{model.id}</code>
          <span className="text-fg-muted">Root ID</span>
          <code className="font-mono text-fg break-all">{model.root}</code>
          <span className="text-fg-muted">Provider</span>
          <span>{model.provider}</span>
          <span className="text-fg-muted">Type</span>
          <span>{model.type}</span>
          <span className="text-fg-muted">Context window</span>
          <span>{formatContext(model.context_window)} tokens</span>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="text-[10px] font-bold tracking-wider uppercase text-fg-muted">
          Last 24 Hours
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1">
          <span className="text-fg-muted">Requests</span>
          <span className="font-mono">{formatCompact(stats.total_requests)}</span>
          <span className="text-fg-muted">Errors</span>
          <span className="font-mono">{formatCompact(stats.error_requests)}</span>
          <span className="text-fg-muted">Latency</span>
          <span className="font-mono">
            {stats.avg_latency_ms} ms avg / {stats.min_latency_ms}–{stats.max_latency_ms} ms
          </span>
          <span className="text-fg-muted">TPS</span>
          <span className="font-mono">
            {stats.avg_tps.toFixed(1)} avg / {stats.min_tps.toFixed(1)}–{stats.max_tps.toFixed(1)}
          </span>
          <span className="text-fg-muted">Prompt tokens</span>
          <span className="font-mono">{formatCompact(stats.prompt_tokens)}</span>
          <span className="text-fg-muted">Completion tokens</span>
          <span className="font-mono">{formatCompact(stats.completion_tokens)}</span>
          <span className="text-fg-muted">Cached tokens</span>
          <span className="font-mono">{formatCompact(stats.cached_tokens)}</span>
          <span className="text-fg-muted">Total tokens</span>
          <span className="font-mono">{formatCompact(stats.total_tokens)}</span>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="text-[10px] font-bold tracking-wider uppercase text-fg-muted">
          All-Time Usage
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1">
          <span className="text-fg-muted">Requests</span>
          <span className="font-mono">{formatCompact(model.all_time.total_requests)}</span>
          <span className="text-fg-muted">Success rate</span>
          <span className="font-mono">
            {model.all_time.total_requests > 0 ? `${model.all_time.success_rate.toFixed(1)}%` : "—"}
          </span>
          <span className="text-fg-muted">Avg latency</span>
          <span className="font-mono">
            {model.all_time.avg_latency_ms > 0 ? `${model.all_time.avg_latency_ms} ms` : "—"}
          </span>
          <span className="text-fg-muted">Prompt tokens</span>
          <span className="font-mono">{formatCompact(model.all_time.prompt_tokens)}</span>
          <span className="text-fg-muted">Completion tokens</span>
          <span className="font-mono">{formatCompact(model.all_time.completion_tokens)}</span>
          <span className="text-fg-muted">Cached tokens</span>
          <span className="font-mono">{formatCompact(model.all_time.cached_tokens)}</span>
          <span className="text-fg-muted">Total tokens</span>
          <span className="font-mono">{formatCompact(model.all_time.total_tokens)}</span>
          <span className="text-fg-muted">Last request</span>
          <span>{formatTimeAgo(model.all_time.last_request_at)}</span>
        </div>
      </div>
    </div>
  );
}

export const ModelsTab: React.FC = () => {
  const [keys, setKeys] = useState<ClientKeyItem[]>([]);
  const [selectedKeyId, setSelectedKeyId] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("neko_models_key_filter") || "";
    }
    return "";
  });
  const [data, setData] = useState<RouterModelsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [providerFilter, setProviderFilter] = useState("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const persistKeyFilter = (keyId: string) => {
    setSelectedKeyId(keyId);
    try {
      if (keyId) localStorage.setItem("neko_models_key_filter", keyId);
      else localStorage.removeItem("neko_models_key_filter");
    } catch {
      // ignore
    }
  };

  const loadKeys = async () => {
    try {
      const res = await apiRequest<{ keys: ClientKeyItem[] }>("/api/keys");
      setKeys(res.keys || []);
    } catch (e) {
      console.error("Failed to load client keys:", e);
    }
  };

  const loadModels = async (keyId: string, silent = false) => {
    if (!silent) {
      setLoading(true);
      setData(null);
    }
    setError("");
    try {
      const res = await apiRequest<RouterModelsResponse>(
        `/api/models${keyId ? `?keyId=${encodeURIComponent(keyId)}` : ""}`,
      );
      setData(res);
    } catch (e: any) {
      setError(e?.message || "Failed to load model catalog");
      if (!silent) setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadKeys();
  }, []);

  useEffect(() => {
    loadModels(selectedKeyId);
    setExpandedId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKeyId]);

  useAutoRefresh(() => loadModels(selectedKeyId, true), 30000, Boolean(selectedKeyId));

  const selectedKey = useMemo(
    () => keys.find((k) => k.id === selectedKeyId) || null,
    [keys, selectedKeyId],
  );

  const providers = useMemo(() => {
    const set = new Set<string>();
    (data?.models || []).forEach((m) => {
      if (m.provider) set.add(m.provider);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const filteredModels = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (data?.models || []).filter((m) => {
      if (providerFilter !== "all" && m.provider !== providerFilter) return false;
      if (!query) return true;
      return (
        m.id.toLowerCase().includes(query) ||
        (m.name || "").toLowerCase().includes(query) ||
        (m.root || "").toLowerCase().includes(query) ||
        (m.provider || "").toLowerCase().includes(query)
      );
    });
  }, [data, search, providerFilter]);

  const copyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const copyAll = () => {
    if (filteredModels.length === 0) return;
    copyText(filteredModels.map((m) => m.id).join("\n"), "__all__");
  };

  const hasNoProviders = Boolean(data?.key) && (data?.key?.allowedProviders?.length || 0) === 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-fg flex items-center space-x-2">
            <Boxes className="w-4 h-4 text-brand-400" />
            <span>Router Model Catalog</span>
          </h2>
          <p className="text-[11px] text-fg-subtle mt-0.5">
            Model IDs resolved exactly like <code className="font-mono">/v1/models</code> — copy
            them straight into your AI client. Filter by client key to see only the models that key
            can actually use.
          </p>
        </div>
        <div className="flex items-center space-x-2 shrink-0">
          <button
            onClick={copyAll}
            disabled={filteredModels.length === 0}
            className="skeuo-btn inline-flex items-center space-x-1.5 px-3 py-2 text-xs font-medium rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            title="Copy all visible model IDs"
          >
            {copiedId === "__all__" ? (
              <Check className="w-3.5 h-3.5 text-success-fg" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>
              {copiedId === "__all__" ? "Copied!" : `Copy IDs (${filteredModels.length})`}
            </span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="skeuo-card p-4 space-y-3">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-5">
            <label
              htmlFor="model-key-filter"
              className="block text-[10px] font-bold tracking-wider uppercase text-fg-muted mb-1.5"
            >
              Filter by Client Key
            </label>
            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 text-fg-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                id="model-key-filter"
                value={selectedKeyId}
                onChange={(e) => persistKeyFilter(e.target.value)}
                className="w-full pl-8 pr-3 py-2 text-xs rounded-md border border-line bg-surface-2 text-fg focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer"
              >
                <option value="">All Models — no key filter</option>
                {keys.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name} — {k.displayKey}
                    {k.isActive ? "" : " (inactive)"}
                    {k.isFollowUpstream ? " · pass-through" : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="lg:col-span-4">
            <label
              htmlFor="model-search"
              className="block text-[10px] font-bold tracking-wider uppercase text-fg-muted mb-1.5"
            >
              Search Model
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-fg-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="model-search"
                type="text"
                name="model-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search id, name, provider..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-md border border-line bg-surface-2 text-fg placeholder:text-fg-subtle focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          <div className="lg:col-span-3">
            <label
              htmlFor="model-provider-filter"
              className="block text-[10px] font-bold tracking-wider uppercase text-fg-muted mb-1.5"
            >
              Provider
            </label>
            <select
              id="model-provider-filter"
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md border border-line bg-surface-2 text-fg focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer"
            >
              <option value="all">All providers ({providers.length})</option>
              {providers.map((provider) => (
                <option key={provider} value={provider}>
                  {provider}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Selected key summary */}
        {selectedKey ? (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line text-[11px]">
            <span className="inline-flex items-center space-x-1.5 font-semibold text-fg">
              <span
                className={`w-1.5 h-1.5 rounded-full ${selectedKey.isActive ? "bg-success-solid" : "bg-surface-4"}`}
              />
              <span>{selectedKey.name}</span>
            </span>
            <code className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-3 text-fg-muted">
              {selectedKey.displayKey}
            </code>
            <span className="px-1.5 py-0.5 rounded border border-line text-fg-subtle">
              {(selectedKey.allowedProviders || []).length} provider
              {(selectedKey.allowedProviders || []).length === 1 ? "" : "s"} enabled
            </span>
            {selectedKey.isFollowUpstream && (
              <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded border border-warning-border bg-warning-bg text-warning-fg">
                <Shuffle className="w-3 h-3" />
                <span>pass-through</span>
              </span>
            )}
            {!selectedKey.isFollowUpstream && (
              <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded border border-line text-fg-subtle">
                <ShieldCheck className="w-3 h-3" />
                <span>{selectedKey.roundRobinProviders ? "round-robin" : "primary only"}</span>
              </span>
            )}
            {selectedKey.tokenLimit ? (
              <span className="text-fg-subtle">
                quota {formatCompact(selectedKey.usedTokens)} /{" "}
                {formatCompact(selectedKey.tokenLimit)} tokens
              </span>
            ) : null}
          </div>
        ) : (
          <div className="flex items-center space-x-1.5 pt-2 border-t border-line text-[11px] text-fg-subtle">
            <Activity className="w-3.5 h-3.5" />
            <span>
              Showing every model available across all active upstream providers (no key scoping).
            </span>
          </div>
        )}
      </div>

      {/* Stats */}
      {data && (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
          <StatCard
            label="Models"
            value={String(data.stats.total_models)}
            hint={`${data.stats.operational_models} operational · ${data.stats.idle_models} idle`}
            icon={<Boxes className="w-3.5 h-3.5" />}
            accent="bg-brand-subtle text-brand-400"
          />
          <StatCard
            label="Requests 24h"
            value={formatCompact(data.stats.requests_24h)}
            hint={
              data.stats.requests_24h > 0
                ? `${data.stats.success_rate_24h.toFixed(1)}% success rate`
                : "no traffic yet"
            }
            icon={<Activity className="w-3.5 h-3.5" />}
            accent="bg-success-bg text-success-fg"
          />
          <StatCard
            label="Tokens 24h"
            value={formatCompact(data.stats.total_tokens_24h)}
            hint="prompt + completion"
            icon={<Hash className="w-3.5 h-3.5" />}
            accent="bg-info-bg text-info-fg"
          />
          <StatCard
            label="Avg Latency"
            value={
              data.stats.avg_latency_ms > 0
                ? `${data.stats.avg_latency_ms.toLocaleString()} ms`
                : "—"
            }
            hint="weighted by requests"
            icon={<Gauge className="w-3.5 h-3.5" />}
            accent="bg-warning-bg text-warning-fg"
          />
          <StatCard
            label="Avg TPS"
            value={data.stats.avg_tps > 0 ? data.stats.avg_tps.toFixed(1) : "—"}
            hint="tokens per second"
            icon={<Zap className="w-3.5 h-3.5" />}
            accent="bg-brand-subtle text-brand-400"
          />
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="flex items-start space-x-2 p-3 rounded-xl border border-danger-border bg-danger-bg text-xs text-danger-fg">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold">Could not load the model catalog</p>
            <p className="text-[11px] mt-0.5 opacity-90">{error}</p>
          </div>
          <button
            onClick={() => loadModels(selectedKeyId)}
            className="skeuo-btn px-2 py-1 rounded text-[11px] font-medium"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading */}
      {loading && !data ? (
        <div className="flex items-center justify-center py-20 text-fg-subtle">
          <Loader2 className="w-7 h-7 animate-spin" />
        </div>
      ) : (
        <div className="skeuo-card overflow-hidden">
          {/* Mobile: stacked cards (tables are unusable on narrow screens) */}
          <div className="lg:hidden divide-y divide-line-subtle">
            {filteredModels.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <ModelsEmptyState
                  hasNoProviders={hasNoProviders}
                  hasModels={Boolean(data && data.models.length > 0)}
                />
              </div>
            ) : (
              filteredModels.map((model) => {
                const isCopied = copiedId === model.id;
                const isExpanded = expandedId === model.id;
                const stats = model.summary_24h;
                return (
                  <div key={model.id} className="p-3.5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <code className="block font-mono text-[11px] font-semibold text-fg break-all whitespace-normal">
                          {model.id}
                        </code>
                        <p className="text-[10px] text-fg-subtle mt-0.5 break-words">
                          {model.name}
                          {model.root && model.root !== model.id ? ` · root: ${model.root}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Copy ${model.id}`}
                          onClick={() => copyText(model.id, model.id)}
                          className={`p-1.5 rounded border transition-colors cursor-pointer ${isCopied ? "border-success-border bg-success-bg text-success-fg" : "border-line text-fg-subtle hover:text-fg hover:bg-surface-3"}`}
                        >
                          {isCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          aria-label={isExpanded ? "Hide model details" : "Show model details"}
                          aria-expanded={isExpanded}
                          onClick={() => setExpandedId(isExpanded ? null : model.id)}
                          className="p-1.5 rounded skeuo-btn cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-line bg-surface-3 text-[10px] font-medium text-fg-muted">
                        {model.provider}
                      </span>
                      <StatusBadge status={model.status} />
                      <span className="text-[10px] text-fg-muted">{model.type}</span>
                      <CapabilityBadges model={model} />
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center rounded-md bg-surface-2 border border-line px-2 py-2">
                      <div>
                        <div className="text-[9px] uppercase tracking-wider text-fg-muted">
                          Requests
                        </div>
                        <div className="font-mono text-xs font-semibold text-fg">
                          {formatCompact(stats.total_requests)}
                        </div>
                      </div>
                      <div className="border-x border-line">
                        <div className="text-[9px] uppercase tracking-wider text-fg-muted">
                          Latency
                        </div>
                        <div className="font-mono text-xs font-semibold text-fg">
                          {stats.avg_latency_ms > 0 ? `${stats.avg_latency_ms} ms` : "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase tracking-wider text-fg-muted">
                          Tokens
                        </div>
                        <div className="font-mono text-xs font-semibold text-fg">
                          {formatCompact(stats.total_tokens)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] text-fg-subtle">
                      <span>
                        Success{" "}
                        <span className="font-mono text-fg">
                          {stats.total_requests > 0 ? `${stats.success_rate.toFixed(1)}%` : "—"}
                        </span>
                      </span>
                      <span>
                        TPS{" "}
                        <span className="font-mono text-fg">
                          {stats.avg_tps > 0 ? stats.avg_tps.toFixed(1) : "—"}
                        </span>
                      </span>
                      <span className="inline-flex items-center space-x-1">
                        <Clock className="w-3 h-3" />
                        <span>{formatTimeAgo(stats.last_request_at)}</span>
                      </span>
                    </div>

                    {isExpanded && (
                      <div className="pt-3 border-t border-line">
                        <ModelDetails model={model} />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop: full statistics table */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[980px]">
              <thead className="border-b border-line bg-surface-2 text-fg-subtle font-medium">
                <tr>
                  <th className="px-4 py-3">Model ID</th>
                  <th className="px-4 py-3">Provider</th>
                  <th className="px-4 py-3">Capabilities</th>
                  <th className="px-4 py-3">Context</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Req 24h</th>
                  <th className="px-4 py-3 text-right">Success</th>
                  <th className="px-4 py-3 text-right">Latency</th>
                  <th className="px-4 py-3 text-right">TPS</th>
                  <th className="px-4 py-3 text-right">Tokens 24h</th>
                  <th className="px-4 py-3">Last used</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle text-fg-muted">
                {filteredModels.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-5 py-14 text-center">
                      <ModelsEmptyState
                        hasNoProviders={hasNoProviders}
                        hasModels={Boolean(data && data.models.length > 0)}
                      />
                    </td>
                  </tr>
                ) : (
                  filteredModels.map((model) => {
                    const isCopied = copiedId === model.id;
                    const isExpanded = expandedId === model.id;
                    const stats = model.summary_24h;
                    return (
                      <React.Fragment key={model.id}>
                        <tr
                          onClick={() => setExpandedId(isExpanded ? null : model.id)}
                          className="hover:bg-surface-3 transition-colors cursor-pointer"
                        >
                          <td className="px-4 py-3 align-top">
                            <div className="flex items-start space-x-2">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  copyText(model.id, model.id);
                                }}
                                className={`mt-0.5 p-1 rounded border transition-colors cursor-pointer ${isCopied ? "border-success-border bg-success-bg text-success-fg" : "border-line text-fg-subtle hover:text-fg hover:bg-surface-3"}`}
                                title="Copy model ID"
                              >
                                {isCopied ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <div className="min-w-0">
                                <code className="block font-mono text-[11px] font-semibold text-fg break-all">
                                  {model.id}
                                </code>
                                <span className="block text-[10px] text-fg-subtle mt-0.5 break-all">
                                  {model.name}
                                  {model.root && model.root !== model.id
                                    ? ` · root: ${model.root}`
                                    : ""}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 align-top">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-line bg-surface-3 text-[10px] font-medium text-fg-muted">
                              {model.provider}
                            </span>
                            <span className="block text-[10px] text-fg-muted mt-1">
                              {model.type}
                            </span>
                          </td>
                          <td className="px-4 py-3 align-top">
                            <CapabilityBadges model={model} />
                          </td>
                          <td className="px-4 py-3 align-top font-mono text-[11px] text-fg-muted">
                            {formatContext(model.context_window)}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <span
                              className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold capitalize ${STATUS_STYLES[model.status] || STATUS_STYLES.idle}`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[model.status] || STATUS_DOT.idle}`}
                              />
                              <span>{model.status}</span>
                            </span>
                          </td>
                          <td className="px-4 py-3 align-top text-right font-mono text-[11px]">
                            {formatCompact(stats.total_requests)}
                          </td>
                          <td className="px-4 py-3 align-top text-right font-mono text-[11px]">
                            {stats.total_requests > 0 ? `${stats.success_rate.toFixed(1)}%` : "—"}
                          </td>
                          <td className="px-4 py-3 align-top text-right font-mono text-[11px]">
                            {stats.avg_latency_ms > 0 ? `${stats.avg_latency_ms} ms` : "—"}
                          </td>
                          <td className="px-4 py-3 align-top text-right font-mono text-[11px]">
                            {stats.avg_tps > 0 ? stats.avg_tps.toFixed(1) : "—"}
                          </td>
                          <td className="px-4 py-3 align-top text-right font-mono text-[11px]">
                            {formatCompact(stats.total_tokens)}
                          </td>
                          <td className="px-4 py-3 align-top text-[11px] text-fg-subtle whitespace-nowrap">
                            <span className="inline-flex items-center space-x-1">
                              <Clock className="w-3 h-3" />
                              <span>{formatTimeAgo(stats.last_request_at)}</span>
                            </span>
                          </td>
                          <td className="px-4 py-3 align-top text-right">
                            <div className="inline-flex items-center space-x-1">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  copyText(model.id, `row-${model.id}`);
                                }}
                                className="px-2 py-1 rounded skeuo-btn text-[10px] font-semibold cursor-pointer"
                                title="Copy model ID"
                              >
                                {copiedId === `row-${model.id}` ? "Copied" : "Copy ID"}
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedId(isExpanded ? null : model.id);
                                }}
                                className="p-1 rounded skeuo-btn cursor-pointer"
                                title={isExpanded ? "Hide details" : "Show details"}
                              >
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-surface-2">
                            <td colSpan={12} className="px-5 py-4">
                              <ModelDetails model={model} />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {filteredModels.length > 0 && (
            <div className="px-4 py-2.5 border-t border-line flex flex-col sm:flex-row items-center justify-between gap-1 text-[10px] text-fg-subtle">
              <span>
                Showing {filteredModels.length} of {data?.models.length || 0} model
                {(data?.models.length || 0) === 1 ? "" : "s"}
                {selectedKey ? ` accessible by “${selectedKey.name}”` : " across all providers"}
              </span>
              <span>
                Copy an ID and use it directly as the <code className="font-mono">model</code>{" "}
                parameter via the router.
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
