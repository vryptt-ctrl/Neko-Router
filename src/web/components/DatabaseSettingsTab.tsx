import React, { useState, useEffect, useRef } from "react";
import {
  Database,
  Download,
  Upload,
  Server,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Sparkles,
  Zap,
  Trash2,
  FileCode2,
  Flame,
  ShieldCheck,
  Clock,
  Tags,
  Loader2,
} from "lucide-react";
import {
  apiRequest,
  type SystemInfo,
  type OptimizationSettings,
} from "../lib/api";
import { useAutoRefresh } from "../hooks/useAutoRefresh";

const formatBytes = (bytes?: number): string => {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const unitIndex = Math.min(Math.max(i, 0), units.length - 1);
  const val = bytes / Math.pow(1024, unitIndex);
  return `${parseFloat(val.toFixed(2))} ${units[unitIndex]}`;
};

const formatUptime = (totalSeconds?: number): string => {
  if (!totalSeconds || totalSeconds <= 0) return "0s";
  const d = Math.floor(totalSeconds / 86400);
  const h = Math.floor((totalSeconds % 86400) / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);

  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}m`);
  parts.push(`${s}s`);

  return parts.join(" ");
};

export const DatabaseSettingsTab: React.FC = () => {
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(true);

  // Global Optimizations state
  const [optimizations, setOptimizations] = useState<OptimizationSettings>({
    cacheEnabled: true,
    rtkCompression: false,
    cavemanMode: false,
    minifyPrompt: false,
    cacheTtlSeconds: 3600,
    httpsOnly: false,
    requestTimeoutSeconds: 0,
    modelPrefixEnabled: true,
  });
  const [optSaving, setOptSaving] = useState(false);
  const [cacheClearStatus, setCacheClearStatus] = useState<string | null>(null);

  // Import DB state
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState<{ success?: boolean; message?: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Model health reset state
  const [clearingErrorLogs, setClearingErrorLogs] = useState(false);
  const [errorClearStatus, setErrorClearStatus] = useState<{ success?: boolean; message?: string } | null>(null);

  const loadOptimizations = async () => {
    try {
      const data = await apiRequest<OptimizationSettings>("/api/admin/settings/optimizations");
      setOptimizations(data);
    } catch (e) {
      console.error(e);
    }
  };

  const updateOpt = async (patch: Partial<OptimizationSettings>) => {
    const updated = { ...optimizations, ...patch };
    setOptimizations(updated);
    setOptSaving(true);
    try {
      await apiRequest("/api/admin/settings/optimizations", {
        method: "POST",
        body: JSON.stringify(patch),
      });
    } catch (e) {
      console.error("Failed to save optimization settings:", e);
    } finally {
      setOptSaving(false);
    }
  };

  const handleClearCache = async () => {
    try {
      const res = await apiRequest<{ cleared: number }>("/api/admin/cache/clear", {
        method: "POST",
      });
      setCacheClearStatus(`Purged ${res.cleared} cached responses`);
      setTimeout(() => setCacheClearStatus(null), 3000);
    } catch (e: any) {
      setCacheClearStatus(`Error clearing cache: ${e.message}`);
      setTimeout(() => setCacheClearStatus(null), 3000);
    }
  };

  const handleClearErrorLogs = async () => {
    if (
      !confirm(
        "Delete all failed/error telemetry records? Model success rates will be recalculated from successful requests only (back toward 100%). This cannot be undone."
      )
    ) {
      return;
    }

    setClearingErrorLogs(true);
    setErrorClearStatus(null);
    try {
      const res = await apiRequest<{ success: boolean; deleted: number }>(
        "/api/admin/telemetry/clear-errors",
        { method: "POST" }
      );
      setErrorClearStatus({
        success: true,
        message: `Cleared ${res.deleted} failed/error record${res.deleted === 1 ? "" : "s"}. Model status recalculated.`,
      });
    } catch (e: any) {
      setErrorClearStatus({
        success: false,
        message: e.message || "Failed to clear error records",
      });
    } finally {
      setClearingErrorLogs(false);
    }
  };

  const loadSystemInfo = async (silent = false) => {
    if (!silent) setLoadingInfo(true);
    try {
      const data = await apiRequest<SystemInfo>("/api/admin/system");
      setSystemInfo(data);
    } catch (e) {
      console.error(e);
    } finally {
      if (!silent) setLoadingInfo(false);
    }
  };

  useEffect(() => {
    loadSystemInfo();
    loadOptimizations();
  }, []);

  useAutoRefresh(() => loadSystemInfo(true), 30000);

  const handleExportDb = () => {
    window.location.href = "/api/admin/db/export";
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!confirm("Warning: Importing a database will replace all current keys and logs. Make sure you have exported a backup first. Proceed?")) {
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setImporting(true);
    setImportStatus(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/admin/db/import", {
        method: "POST",
        body: formData,
        credentials: "include",
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to import database");
      }

      setImportStatus({
        success: true,
        message: "Database imported and verified successfully! Refreshing view...",
      });

      setTimeout(() => {
        window.location.reload();
      }, 1500);
    } catch (err: any) {
      setImportStatus({
        success: false,
        message: err.message || "Failed to import database",
      });
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  if (loadingInfo && !systemInfo) {
    return (
      <div className="flex items-center justify-center py-24 text-fg-subtle">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold tracking-tight text-fg">
          Global Router & System Settings
        </h2>
        <p className="text-xs text-fg-subtle">
          Configure global prompt compression, token caching engines, database backups, and security credentials.
        </p>
      </div>

      {/* Global Prompt & Token Optimizers Card */}
      <div className="skeuo-card p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-line">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-md bg-warning-bg text-warning-fg">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-fg flex items-center space-x-2">
                <span>Global Prompt & Token Optimizers</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-success-bg text-success-fg border border-success-border">
                  Global Active
                </span>
              </h3>
              <p className="text-xs text-fg-subtle">
                Applied automatically to all inbound OpenAI and Anthropic proxy requests.
              </p>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            {optSaving && (
              <span className="inline-flex items-center text-[11px] text-fg-subtle space-x-1">
                <RefreshCw className="w-3 h-3 animate-spin" />
                <span>Saving...</span>
              </span>
            )}
            {cacheClearStatus && (
              <span className="text-[11px] text-success-fg font-medium animate-pulse">
                {cacheClearStatus}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 1. Exact Response Cache Engine */}
          <div className="skeuo-card-subtle p-4 rounded-md space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Sparkles className="w-4 h-4 text-success-fg" />
                <span className="text-xs font-semibold text-fg">
                  Response Cache Engine
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={optimizations.cacheEnabled}
                onClick={() => updateOpt({ cacheEnabled: !optimizations.cacheEnabled })}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-line transition-colors duration-200 ease-in-out focus:outline-none ${ optimizations.cacheEnabled ? "bg-success-solid shadow-[var(--highlight-top)]" : "bg-surface-3" }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-surface-2 shadow-sm ring-0 transition duration-200 ease-in-out ${ optimizations.cacheEnabled ? "translate-x-4" : "translate-x-0" }`}
                />
              </button>
            </div>
            <p className="text-[11px] text-fg-subtle leading-relaxed">
              Caches exact prompt completions in SQLite. Subsequent identical requests bypass upstream providers with instant 0ms TTFT.
            </p>
            {optimizations.cacheEnabled && (
              <div className="pt-2 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center space-x-1.5">
                  <span className="text-[11px] text-fg-subtle">TTL:</span>
                  <input
                    type="number"
                    min={60}
                    step={60}
                    value={optimizations.cacheTtlSeconds}
                    onChange={(e) =>
                      updateOpt({ cacheTtlSeconds: parseInt(e.target.value, 10) || 3600 })
                    }
                    className="w-20 px-2 py-1 rounded-md skeuo-inset text-fg text-[11px] font-mono focus:outline-none"
                  />
                  <span className="text-[11px] text-fg-subtle">sec</span>
                </div>
                <button
                  type="button"
                  onClick={handleClearCache}
                  className="skeuo-btn inline-flex items-center space-x-1 px-2.5 py-1 text-[11px] font-medium rounded-md text-fg-muted hover:text-danger-fg transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Purge Cache</span>
                </button>
              </div>
            )}
          </div>

          {/* 2. RTK Compression */}
          <div className="skeuo-card-subtle p-4 rounded-md space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <FileCode2 className="w-4 h-4 text-info-fg" />
                <span className="text-xs font-semibold text-fg">
                  RTK Compression
                </span>
                <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-info-bg text-info-fg">
                  De-duplicate
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={optimizations.rtkCompression}
                onClick={() => updateOpt({ rtkCompression: !optimizations.rtkCompression })}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-line transition-colors duration-200 ease-in-out focus:outline-none ${ optimizations.rtkCompression ? "bg-success-solid shadow-[var(--highlight-top)]" : "bg-surface-3" }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-surface-2 shadow-sm ring-0 transition duration-200 ease-in-out ${ optimizations.rtkCompression ? "translate-x-4" : "translate-x-0" }`}
                />
              </button>
            </div>
            <p className="text-[11px] text-fg-subtle leading-relaxed">
              Repeated Token Knowledge pruning: strips identical duplicate lines, redundant sentences, and repetitive chat history bloat before forwarding upstream.
            </p>
          </div>

          {/* 3. Caveman Mode */}
          <div className="skeuo-card-subtle p-4 rounded-md space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Flame className="w-4 h-4 text-warning-fg" />
                <span className="text-xs font-semibold text-fg">
                  Caveman Mode
                </span>
                <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-warning-bg text-warning-fg">
                  Ultra-Dense
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={optimizations.cavemanMode}
                onClick={() => updateOpt({ cavemanMode: !optimizations.cavemanMode })}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-line transition-colors duration-200 ease-in-out focus:outline-none ${ optimizations.cavemanMode ? "bg-success-solid shadow-[var(--highlight-top)]" : "bg-surface-3" }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-surface-2 shadow-sm ring-0 transition duration-200 ease-in-out ${ optimizations.cavemanMode ? "translate-x-4" : "translate-x-0" }`}
                />
              </button>
            </div>
            <p className="text-[11px] text-fg-subtle leading-relaxed">
              Injects dense brevity instructions. Omit all pleasantries, greetings, apologies, and conversational fluff to slash output tokens.
            </p>
          </div>

          {/* 4. Whitespace & Prompt Minifier */}
          <div className="skeuo-card-subtle p-4 rounded-md space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Zap className="w-4 h-4 text-info-fg" />
                <span className="text-xs font-semibold text-fg">
                  Prompt Minifier
                </span>
                <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-info-bg text-info-fg">
                  Trim Space
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={optimizations.minifyPrompt}
                onClick={() => updateOpt({ minifyPrompt: !optimizations.minifyPrompt })}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-line transition-colors duration-200 ease-in-out focus:outline-none ${ optimizations.minifyPrompt ? "bg-success-solid shadow-[var(--highlight-top)]" : "bg-surface-3" }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-surface-2 shadow-sm ring-0 transition duration-200 ease-in-out ${ optimizations.minifyPrompt ? "translate-x-4" : "translate-x-0" }`}
                />
              </button>
            </div>
            <p className="text-[11px] text-fg-subtle leading-relaxed">
              Minifies prompt payloads by trimming trailing whitespace and collapsing consecutive line breaks before hitting the model tokenizers.
            </p>
          </div>

              {/* 5. Provider Model Prefix */}
              <div className="skeuo-card-subtle p-4 rounded-md space-y-3 col-span-1 md:col-span-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <Tags className="w-4 h-4 text-brand-400" />
                    <span className="text-xs font-semibold text-fg">
                      Provider Model Prefix
                    </span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-brand-subtle text-brand-300">
                      {optimizations.modelPrefixEnabled ? "Prefix Shown" : "Unified Names"}
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={optimizations.modelPrefixEnabled}
                    onClick={() => updateOpt({ modelPrefixEnabled: !optimizations.modelPrefixEnabled })}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-line transition-colors duration-200 ease-in-out focus:outline-none ${ optimizations.modelPrefixEnabled ? "bg-success-solid shadow-[var(--highlight-top)]" : "bg-surface-3" }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-surface-2 shadow-sm ring-0 transition duration-200 ease-in-out ${ optimizations.modelPrefixEnabled ? "translate-x-4" : "translate-x-0" }`}
                    />
                  </button>
                </div>
                <p className="text-[11px] text-fg-subtle leading-relaxed">
                  When enabled, the /v1/models list shows each provider's prefix (e.g. <span className="font-mono">bb/glm-flash</span>). When disabled, prefixes are hidden and duplicate models from multiple providers collapse into a single unified entry.
                </p>
              </div>

              {/* 6. HTTPS-Only API Enforcement */}
          <div className="skeuo-card-subtle p-4 rounded-md space-y-3 col-span-1 md:col-span-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <ShieldCheck className="w-4 h-4 text-success-fg" />
                <span className="text-xs font-semibold text-fg">
                  HTTPS-Only API Enforcement
                </span>
                <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-brand-subtle text-brand-300">
                  Strict TLS
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={optimizations.httpsOnly}
                onClick={() => updateOpt({ httpsOnly: !optimizations.httpsOnly })}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-line transition-colors duration-200 ease-in-out focus:outline-none ${ optimizations.httpsOnly ? "bg-success-solid shadow-[var(--highlight-top)]" : "bg-surface-3" }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-surface-2 shadow-sm ring-0 transition duration-200 ease-in-out ${ optimizations.httpsOnly ? "translate-x-4" : "translate-x-0" }`}
                />
              </button>
            </div>
            <p className="text-[11px] text-fg-subtle leading-relaxed">
              Rejects unencrypted HTTP requests to AI proxy endpoints (/v1/chat/completions, /v1/messages, /v1/models). Enforces TLS encryption via protocol check and X-Forwarded-Proto inspection.
            </p>
          </div>

              {/* 7. Request Timeout (API Duration Limit) */}
          <div className="skeuo-card-subtle p-4 rounded-md space-y-3 col-span-1 md:col-span-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center space-x-2">
                <Clock className="w-4 h-4 text-warning-fg" />
                <span className="text-xs font-semibold text-fg">
                  Request Timeout (API Duration Limit)
                </span>
                <span className="text-[9px] px-1.5 py-0.2 rounded font-bold uppercase bg-warning-bg text-warning-fg">
                  {(optimizations.requestTimeoutSeconds ?? 0) === 0
                    ? "Unlimited (0s)"
                    : `${optimizations.requestTimeoutSeconds}s Limit`}
                </span>
              </div>

              {/* Number input and preset buttons */}
              <div className="flex items-center space-x-2">
                <div className="relative w-28">
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={optimizations.requestTimeoutSeconds ?? 0}
                    onChange={(e) => {
                      const val = Math.max(0, parseInt(e.target.value || "0", 10));
                      updateOpt({ requestTimeoutSeconds: val });
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md skeuo-inset text-fg pr-6 focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-fg-subtle font-mono pointer-events-none">
                    s
                  </span>
                </div>

                <div className="flex items-center space-x-1">
                  {[0, 30, 60, 120, 300].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => updateOpt({ requestTimeoutSeconds: preset })}
                      className={`px-2 py-1 text-[10px] font-mono font-medium rounded transition-colors ${ (optimizations.requestTimeoutSeconds ?? 0) === preset ? "bg-warning-solid text-fg-inverse font-bold" : "skeuo-btn text-fg-muted hover:text-warning-fg" }`}
                    >
                      {preset === 0 ? "Unlimited" : `${preset}s`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <p className="text-[11px] text-fg-subtle leading-relaxed">
              Sets the maximum duration (in seconds) allowed for AI proxy requests before timing out with HTTP 504. Default is <code className="font-mono text-warning-fg font-semibold">0</code> (unlimited duration).
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Database Management Card */}
        <div className="skeuo-card p-6 space-y-5">
          <div className="flex items-center space-x-2 pb-2 border-b border-line">
            <Database className="w-5 h-5 text-brand-400" />
            <h3 className="text-sm font-semibold text-fg">
              Database Persistence & WAL
            </h3>
          </div>

          <p className="text-xs text-fg-subtle leading-relaxed">
            Neko-Router runs on native <code className="font-mono text-fg">bun:sqlite</code> with Write-Ahead Logging (<code className="font-mono text-fg">PRAGMA journal_mode = WAL</code>) for high concurrent throughput.
          </p>

          {importStatus && (
            <div
              className={`p-3 rounded-md text-xs flex items-center space-x-2 ${ importStatus.success ? "bg-success-bg border border-success-border text-success-fg" : "bg-danger-bg border border-danger-border text-danger-fg" }`}
            >
              {importStatus.success ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{importStatus.message}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            {/* Export Button */}
            <button
              onClick={handleExportDb}
              className="skeuo-card-subtle p-4 rounded-md text-left transition-all group"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-fg">
                  Export Database
                </span>
                <Download className="w-4 h-4 text-fg-muted group-hover:text-fg transition-colors" />
              </div>
              <p className="text-[11px] text-fg-subtle">
                Checkpoints WAL and downloads a full <code className="font-mono">.sqlite</code> binary snapshot.
              </p>
            </button>

            {/* Import Button */}
            <div>
              <input
                type="file"
                ref={fileInputRef}
                accept=".sqlite,.db"
                onChange={handleImportFileChange}
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={importing}
                className="w-full h-full skeuo-card-subtle p-4 rounded-md text-left transition-all group disabled:opacity-50"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-fg">
                    {importing ? "Validating DB..." : "Import Database"}
                  </span>
                  <Upload className="w-4 h-4 text-fg-muted group-hover:text-fg transition-colors" />
                </div>
                <p className="text-[11px] text-fg-subtle">
                  Upload an existing database with schema and integrity verification.
                </p>
              </button>
            </div>
          </div>

          {/* Model health reset */}
          <div className="pt-2 border-t border-line space-y-2">
            <button
              type="button"
              onClick={handleClearErrorLogs}
              disabled={clearingErrorLogs}
              className="w-full skeuo-card-subtle p-4 rounded-md text-left transition-all group border border-danger-border disabled:opacity-50"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-danger-fg">
                  {clearingErrorLogs ? "Clearing error records..." : "Reset Model Health Status"}
                </span>
                <Trash2 className="w-4 h-4 text-danger-fg group-hover:scale-110 transition-transform" />
              </div>
              <p className="text-[11px] text-fg-subtle">
                Deletes all failed/error telemetry records so model success rates recalculate back to 100%. HTTP 400 (bad request) responses are no longer counted in model health metrics.
              </p>
            </button>

            {errorClearStatus && (
              <div
                className={`p-3 rounded-md text-xs flex items-center space-x-2 ${ errorClearStatus.success ? "bg-success-bg border border-success-border text-success-fg" : "bg-danger-bg border border-danger-border text-danger-fg" }`}
              >
                {errorClearStatus.success ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{errorClearStatus.message}</span>
              </div>
            )}
          </div>
        </div>

        {/* System Telemetry Info */}
        <div className="lg:col-span-2 skeuo-card p-6 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-line">
            <div className="flex items-center space-x-2">
              <Server className="w-5 h-5 text-success-fg" />
              <h3 className="text-sm font-semibold text-fg">
                Runtime Diagnostics & Engine
              </h3>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div className="skeuo-card-subtle p-3 rounded-md">
              <span className="text-fg-subtle block text-[10px]">Bun Runtime</span>
              <span className="font-mono font-bold text-fg">
                v{systemInfo?.bunVersion || "..."}
              </span>
            </div>

            <div className="skeuo-card-subtle p-3 rounded-md">
              <span className="text-fg-subtle block text-[10px]">Memory (RSS)</span>
              <span className="font-mono font-bold text-fg">
                {systemInfo?.memory?.rssMb || 0} MB
              </span>
            </div>

            <div className="skeuo-card-subtle p-3 rounded-md">
              <span className="text-fg-subtle block text-[10px]">Database Size</span>
              <span className="font-mono font-bold text-fg">
                {systemInfo ? formatBytes(systemInfo.dbSizeBytes) : "..."}
              </span>
            </div>

            <div className="skeuo-card-subtle p-3 rounded-md">
              <span className="text-fg-subtle block text-[10px]">Uptime</span>
              <span className="font-mono font-bold text-fg">
                {systemInfo ? formatUptime(systemInfo.uptimeSeconds) : "..."}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
