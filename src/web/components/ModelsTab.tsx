import {
  Activity,
  AlertTriangle,
  Boxes,
  Check,
  Copy,
  Gauge,
  Hash,
  Loader2,
  Zap,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { apiRequest, type ClientKeyItem, type RouterModelsResponse } from "../lib/api";
import { formatCompact } from "./models/format";
import { ModelAliasesCard } from "./models/ModelAliasesCard";
import { ModelsFilters } from "./models/ModelsFilters";
import { ModelsListView } from "./models/ModelsListView";
import { normalizeModelForView } from "./models/normalize";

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

  const loadKeys = useCallback(async () => {
    try {
      const res = await apiRequest<{ keys: ClientKeyItem[] }>("/api/keys");
      setKeys(res.keys || []);
    } catch (e) {
      console.error("Failed to load client keys:", e);
    }
  }, []);

  const loadModels = useCallback(async (keyId: string, silent = false) => {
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
  }, []);

  useEffect(() => {
    loadKeys();
  }, [loadKeys]);

  useEffect(() => {
    loadModels(selectedKeyId);
    setExpandedId(null);
  }, [selectedKeyId, loadModels]);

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
    return (data?.models || [])
      .filter((m) => {
        if (providerFilter !== "all" && m.provider !== providerFilter) return false;
        if (!query) return true;
        return (
          m.id.toLowerCase().includes(query) ||
          (m.name || "").toLowerCase().includes(query) ||
          (m.root || "").toLowerCase().includes(query) ||
          (m.provider || "").toLowerCase().includes(query)
        );
      })
      .map(normalizeModelForView);
  }, [data, search, providerFilter]);

  const { copied: copiedId, copy: copyText } = useCopyToClipboard(1800);

  const copyAll = () => {
    if (filteredModels.length === 0) return;
    copyText(filteredModels.map((m) => m.id).join("\n"), "__all__");
  };

  const toggleExpand = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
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
            type="button"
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
      <ModelsFilters
        keys={keys}
        selectedKeyId={selectedKeyId}
        onKeyChange={persistKeyFilter}
        selectedKey={selectedKey}
        search={search}
        onSearchChange={setSearch}
        providerFilter={providerFilter}
        onProviderFilterChange={setProviderFilter}
        providers={providers}
      />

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
            type="button"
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
        <ModelsListView
          data={data}
          filteredModels={filteredModels}
          hasNoProviders={hasNoProviders}
          copiedId={copiedId}
          expandedId={expandedId}
          selectedKey={selectedKey}
          onCopy={copyText}
          onToggleExpand={toggleExpand}
        />
      )}

      <ModelAliasesCard models={data?.models || []} />
    </div>
  );
};
