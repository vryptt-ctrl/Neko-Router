import { Loader2 } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import { apiRequest, type OptimizationSettings, type SystemInfo } from "../lib/api";
import { DatabaseCard } from "./settings/DatabaseCard";
import { OptimizersCard } from "./settings/OptimizersCard";
import { SystemDiagnosticsCard } from "./settings/SystemDiagnosticsCard";
import { useConfirm } from "./ui/ConfirmDialog";

export const DatabaseSettingsTab: React.FC = () => {
  const askConfirm = useConfirm();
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
  const [importStatus, setImportStatus] = useState<{ success?: boolean; message?: string } | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Model health reset state
  const [clearingErrorLogs, setClearingErrorLogs] = useState(false);
  const [errorClearStatus, setErrorClearStatus] = useState<{
    success?: boolean;
    message?: string;
  } | null>(null);

  const loadOptimizations = useCallback(async () => {
    try {
      const data = await apiRequest<OptimizationSettings>("/api/admin/settings/optimizations");
      setOptimizations(data);
    } catch (e) {
      console.error(e);
    }
  }, []);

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
    const ok = await askConfirm({
      title: "Clear error records?",
      message:
        "Delete all failed/error telemetry records? Model success rates will be recalculated from successful requests only (back toward 100%). This cannot be undone.",
      tone: "danger",
      confirmLabel: "Clear",
    });
    if (!ok) return;

    setClearingErrorLogs(true);
    setErrorClearStatus(null);
    try {
      const res = await apiRequest<{ success: boolean; deleted: number }>(
        "/api/admin/telemetry/clear-errors",
        { method: "POST" },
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

  const loadSystemInfo = useCallback(async (silent = false) => {
    if (!silent) setLoadingInfo(true);
    try {
      const data = await apiRequest<SystemInfo>("/api/admin/system");
      setSystemInfo(data);
    } catch (e) {
      console.error(e);
    } finally {
      if (!silent) setLoadingInfo(false);
    }
  }, []);

  useEffect(() => {
    loadSystemInfo();
    loadOptimizations();
  }, [loadSystemInfo, loadOptimizations]);

  useAutoRefresh(() => loadSystemInfo(true), 30000);

  const handleExportDb = () => {
    window.location.href = "/api/admin/db/export";
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const ok = await askConfirm({
      title: "Import database?",
      message:
        "Warning: Importing a database will replace all current keys and logs. Make sure you have exported a backup first. Proceed?",
      tone: "danger",
      confirmLabel: "Import",
    });
    if (!ok) {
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
          Configure global prompt compression, token caching engines, database backups, and security
          credentials.
        </p>
      </div>

      <OptimizersCard
        optimizations={optimizations}
        optSaving={optSaving}
        cacheClearStatus={cacheClearStatus}
        updateOpt={updateOpt}
        handleClearCache={handleClearCache}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <DatabaseCard
          importStatus={importStatus}
          importing={importing}
          fileInputRef={fileInputRef}
          onExport={handleExportDb}
          onImportFileChange={handleImportFileChange}
          clearingErrorLogs={clearingErrorLogs}
          errorClearStatus={errorClearStatus}
          onClearErrorLogs={handleClearErrorLogs}
        />

        <SystemDiagnosticsCard systemInfo={systemInfo} />
      </div>
    </div>
  );
};
