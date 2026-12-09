import { Activity, Check, Copy, Globe, Loader2, Search, X } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { apiRequest, type ToolLogItem } from "../lib/api";

function formatCount(value: number): string {
  if (!value) return "0";
  if (value < 1000) return value.toLocaleString();
  return `${(value / 1000).toFixed(1)}k`;
}

export const ToolLogsSection: React.FC<{ refreshKey?: number }> = ({ refreshKey = 0 }) => {
  const [logs, setLogs] = useState<ToolLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedLog, setSelectedLog] = useState<ToolLogItem | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ logs: ToolLogItem[] }>("/api/telemetry/tool-logs?limit=50");
      setLogs(data.logs);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey deliberately restarts the polling interval when the parent requests a refresh; loadLogs is stable.
  useEffect(() => {
    loadLogs();
    const interval = setInterval(loadLogs, 8000);
    return () => clearInterval(interval);
  }, [refreshKey, loadLogs]);

  const { copied: copiedLogId, copy: copyLogId } = useCopyToClipboard<boolean>();
  const handleCopyLogId = (id: string) => copyLogId(id, true);

  return (
    <div className="space-y-4">
      <div className="skeuo-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-surface-2 text-fg-subtle font-medium">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Client Key</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Engine / Target</th>
                <th className="px-4 py-3">Query / URL</th>
                <th className="px-4 py-3">Result</th>
                <th className="px-4 py-3">Latency</th>
                <th className="px-4 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle text-fg-muted">
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-fg-subtle">
                    <Loader2 className="w-6 h-6 mx-auto mb-2 animate-spin opacity-60" />
                    <p className="text-[11px]">Loading tool logs...</p>
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-fg-subtle">
                    <Activity className="w-8 h-8 mx-auto mb-2 opacity-40" />
                    <p className="font-medium">No search or fetch logs yet</p>
                    <p className="text-[11px] mt-1">
                      Call <code className="font-mono text-fg-muted">/v1/tools/search</code> or{" "}
                      <code className="font-mono text-fg-muted">/v1/tools/fetch</code> to see
                      activity here.
                    </p>
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const isOk = log.statusCode >= 200 && log.statusCode < 300;
                  const isWarning = log.statusCode >= 400 && log.statusCode < 500;
                  const isSearch = log.toolType === "search";
                  return (
                    <tr
                      key={log.id}
                      onClick={() => setSelectedLog(log)}
                      className="hover:bg-surface-3 transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3 text-fg-subtle whitespace-nowrap text-[11px]">
                        {new Date(log.createdAt).toLocaleTimeString()}
                      </td>
                      <td className="px-4 py-3 font-medium text-fg">
                        {log.clientKeyName || (
                          <span className="text-fg-subtle italic">Anonymous</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${isSearch ? "bg-info-bg text-info-fg" : "bg-brand-subtle text-brand-300"}`}
                        >
                          {isSearch ? (
                            <Search className="w-3 h-3 mr-1" />
                          ) : (
                            <Globe className="w-3 h-3 mr-1" />
                          )}
                          {log.toolType}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-mono text-[11px] text-fg">
                          {log.provider || (isSearch ? "search" : "fetch")}
                        </span>
                      </td>
                      <td className="px-4 py-3 max-w-[280px]">
                        <span
                          className="block truncate font-mono text-[11px] text-fg-subtle"
                          title={log.query || log.url || ""}
                        >
                          {log.query || log.url || "-"}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-fg-subtle whitespace-nowrap">
                        {isSearch
                          ? `${log.resultCount.toLocaleString()} results`
                          : `${formatCount(log.contentLength)} chars`}
                      </td>
                      <td className="px-4 py-3 text-fg-subtle font-mono text-[11px]">
                        {log.durationMs}ms
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${isOk ? "bg-success-bg text-success-fg border border-success-border" : isWarning ? "bg-warning-bg text-warning-fg border border-warning-border" : "bg-danger-bg text-danger-fg border border-danger-border"}`}
                        >
                          {log.statusCode}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedLog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim backdrop-blur-xs p-4"
          onClick={() => setSelectedLog(null)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setSelectedLog(null);
          }}
          role="dialog"
          aria-modal="true"
          tabIndex={-1}
        >
          <div
            className="w-full max-w-lg skeuo-modal rounded-lg p-5 sm:p-6 text-xs max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Escape") setSelectedLog(null);
            }}
            role="document"
          >
            <div className="flex items-center space-x-3 mb-4 pb-2 border-b border-line">
              <div className="flex items-center space-x-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedLog(null)}
                  className="w-3 h-3 rounded-full skeuo-btn-danger transition-colors inline-block cursor-pointer"
                  title="Close"
                />
                <span className="w-3 h-3 rounded-full bg-warning-solid inline-block" />
                <span className="w-3 h-3 rounded-full bg-success-solid inline-block" />
              </div>
              <h3 className="text-sm font-bold text-fg">Search & Fetch Log Detail</h3>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="ml-auto text-fg-subtle hover:text-fg p-1 rounded hover:bg-surface-3 transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-md skeuo-card-subtle">
                <div className="min-w-0">
                  <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                    Log ID
                  </span>
                  <div className="flex items-center space-x-1.5 mt-0.5">
                    <span className="font-mono text-fg break-all select-all text-xs font-semibold">
                      {selectedLog.id}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyLogId(selectedLog.id)}
                      className="text-fg-subtle hover:text-fg shrink-0 p-1 rounded hover:bg-surface-3 transition-colors cursor-pointer"
                      title="Copy Log ID"
                    >
                      {copiedLogId ? (
                        <Check className="w-3 h-3 text-success-fg" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="min-w-0 sm:text-right">
                  <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                    Timestamp
                  </span>
                  <span className="text-fg text-xs font-mono block mt-0.5">
                    {new Date(selectedLog.createdAt).toLocaleString()}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-md skeuo-card-subtle">
                <div className="min-w-0">
                  <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                    Type
                  </span>
                  <span className="font-mono text-fg block mt-0.5 font-medium capitalize">
                    {selectedLog.toolType}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                    Engine / Target
                  </span>
                  <span className="font-mono text-fg block mt-0.5">
                    {selectedLog.provider ||
                      (selectedLog.toolType === "search" ? "search" : "fetch")}
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-md skeuo-card-subtle">
                <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                  {selectedLog.toolType === "search" ? "Query" : "URL"}
                </span>
                <span className="font-mono text-fg break-all block mt-0.5">
                  {selectedLog.query || selectedLog.url || "-"}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-md skeuo-card-subtle text-center">
                <div className="min-w-0">
                  <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                    Status
                  </span>
                  <span className="font-mono font-bold text-fg text-xs">
                    {selectedLog.statusCode}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                    Latency
                  </span>
                  <span className="font-mono font-bold text-fg text-xs">
                    {selectedLog.durationMs}ms
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                    {selectedLog.toolType === "search" ? "Results" : "Chars"}
                  </span>
                  <span className="font-mono font-bold text-fg text-xs">
                    {selectedLog.toolType === "search"
                      ? selectedLog.resultCount.toLocaleString()
                      : selectedLog.contentLength.toLocaleString()}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                    Client Key
                  </span>
                  <span className="text-fg font-medium block mt-0.5 truncate">
                    {selectedLog.clientKeyName || "Anonymous"}
                  </span>
                </div>
              </div>

              {selectedLog.errorMessage && (
                <div className="p-3 rounded-md bg-danger-bg border border-danger-border text-danger-fg">
                  <span className="font-semibold block mb-1">Error:</span>
                  <pre className="text-[11px] whitespace-pre-wrap break-all font-mono max-h-48 overflow-y-auto">
                    {selectedLog.errorMessage}
                  </pre>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="skeuo-btn-primary px-4 py-2 rounded-md"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
