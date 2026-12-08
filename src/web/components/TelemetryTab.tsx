import { Activity, Check, Copy, Loader2, Radio, Search, Sparkles } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { apiRequest, type TelemetryLogItem } from "../lib/api";
import { ToolLogsSection } from "./ToolLogsSection";

export const TelemetryTab: React.FC = () => {
  const [logs, setLogs] = useState<TelemetryLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedLog, setSelectedLog] = useState<TelemetryLogItem | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [activeSection, setActiveSection] = useState<"requests" | "tools">(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("neko_telemetry_section");
      if (saved === "tools" || saved === "requests") return saved;
    }
    return "requests";
  });

  const setActiveSectionPersisted = (section: "requests" | "tools") => {
    setActiveSection(section);
    try {
      localStorage.setItem("neko_telemetry_section", section);
    } catch {}
  };

  const loadLogs = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ logs: TelemetryLogItem[] }>("/api/telemetry/logs?limit=50");
      setLogs(data.logs);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
    const interval = setInterval(loadLogs, 8000);
    return () => clearInterval(interval);
  }, []);

  const handleCopyLogId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  if (loading && logs.length === 0 && activeSection === "requests") {
    return (
      <div className="flex items-center justify-center py-24 text-fg-subtle">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-fg">Live Telemetry Logs</h2>
          <p className="text-xs text-fg-subtle">
            Inspect AI request telemetry plus search and fetch tool activity.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="flex items-center p-0.5 rounded-md skeuo-inset text-xs">
            {(["requests", "tools"] as const).map((section) => (
              <button
                key={section}
                type="button"
                onClick={() => setActiveSectionPersisted(section)}
                className={`inline-flex items-center px-2.5 py-1 rounded transition-all font-medium cursor-pointer ${activeSection === section ? "skeuo-btn text-fg font-semibold shadow-xs" : "text-fg-muted hover:text-fg"}`}
              >
                {section === "requests" ? (
                  <Activity className="w-3 h-3 mr-1" />
                ) : (
                  <Search className="w-3 h-3 mr-1" />
                )}
                {section === "requests" ? "Request Logs" : "Search & Fetch"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {activeSection === "requests" ? (
        <>
          {/* Logs Table */}
          <div className="skeuo-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-surface-2 text-fg-subtle font-medium">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Client Key</th>
                    <th className="px-4 py-3">Provider & Model</th>
                    <th className="px-4 py-3">Mode</th>
                    <th className="px-4 py-3">Prompt</th>
                    <th className="px-4 py-3">Cached</th>
                    <th className="px-4 py-3">Completion</th>
                    <th className="px-4 py-3">Total Tokens</th>
                    <th className="px-4 py-3">Latency</th>
                    <th className="px-4 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle text-fg-muted">
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-12 text-center text-fg-subtle">
                        <Activity className="w-8 h-8 mx-auto mb-2 opacity-40" />
                        <p className="font-medium">No request telemetry recorded yet</p>
                        <p className="text-[11px] mt-1">
                          Send a request to{" "}
                          <code className="font-mono text-fg-muted">/v1/chat/completions</code> or{" "}
                          <code className="font-mono text-fg-muted">/v1/messages</code> to see logs
                          here.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    logs.map((log) => {
                      const isOk = log.statusCode >= 200 && log.statusCode < 300;
                      const isWarning = log.statusCode >= 400 && log.statusCode < 500;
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
                            <div className="flex items-center space-x-1.5">
                              <span
                                className={`text-[9px] px-1 py-0.2 rounded font-bold uppercase ${log.provider === "openai" ? "bg-success-bg text-success-fg" : "bg-warning-bg text-warning-fg"}`}
                              >
                                {log.provider}
                              </span>
                              <span className="font-mono text-[11px] text-fg">{log.model}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {log.isStreaming ? (
                              <span className="inline-flex items-center text-[10px] font-medium text-info-fg">
                                <Radio className="w-3 h-3 mr-1" />
                                Stream
                              </span>
                            ) : (
                              <span className="text-[10px] text-fg-subtle">JSON</span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-fg-subtle">
                            {log.promptTokens.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 font-mono">
                            {(log.cachedTokens || 0) > 0 ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold text-success-fg bg-success-bg">
                                <Sparkles className="w-3 h-3 mr-1 shrink-0" />
                                {log.cachedTokens.toLocaleString()}
                              </span>
                            ) : (
                              <span className="text-fg-muted text-[11px]">-</span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono text-fg-subtle">
                            {log.completionTokens.toLocaleString()}
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-fg">
                            {log.totalTokens.toLocaleString()}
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

          {/* Log Detail Drawer / Modal */}
          {selectedLog && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-scrim backdrop-blur-xs p-4"
              onClick={() => setSelectedLog(null)}
            >
              <div
                className="w-full max-w-lg skeuo-modal rounded-lg p-5 sm:p-6 text-xs max-h-[90vh] overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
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
                  <h3 className="text-sm font-bold text-fg">Request Telemetry Detail</h3>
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
                          {copiedId ? (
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
                        Endpoint
                      </span>
                      <span className="font-mono text-fg break-all block mt-0.5 font-medium">
                        {selectedLog.endpoint}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                        Model & Provider
                      </span>
                      <div className="flex items-center space-x-1.5 mt-0.5 flex-wrap">
                        <span
                          className={`text-[9px] px-1.5 py-0.2 rounded font-bold uppercase ${selectedLog.provider === "openai" ? "bg-success-bg text-success-fg" : "bg-warning-bg text-warning-fg"}`}
                        >
                          {selectedLog.provider}
                        </span>
                        <span className="font-mono text-fg break-all">{selectedLog.model}</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-md skeuo-card-subtle text-center">
                    <div className="min-w-0">
                      <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                        Prompt
                      </span>
                      <span className="font-mono font-bold text-fg text-xs">
                        {selectedLog.promptTokens.toLocaleString()}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                        Cached
                      </span>
                      <span className="font-mono font-bold text-success-fg text-xs">
                        {(selectedLog.cachedTokens || 0).toLocaleString()}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                        Completion
                      </span>
                      <span className="font-mono font-bold text-fg text-xs">
                        {selectedLog.completionTokens.toLocaleString()}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                        Total
                      </span>
                      <span className="font-mono font-bold text-fg text-xs">
                        {selectedLog.totalTokens.toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-md skeuo-card-subtle">
                    <div className="min-w-0">
                      <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                        Client Key
                      </span>
                      <span className="text-fg font-medium break-all block mt-0.5">
                        {selectedLog.clientKeyName || "Anonymous"}
                      </span>
                    </div>
                    <div className="min-w-0 sm:text-right">
                      <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                        Latency Duration
                      </span>
                      <span className="font-mono text-fg block mt-0.5">
                        {selectedLog.durationMs} ms
                      </span>
                    </div>
                  </div>

                  {selectedLog.errorMessage && (
                    <div className="p-3 rounded-md bg-danger-bg border border-danger-border text-danger-fg">
                      <span className="font-semibold block mb-1">Upstream Error:</span>
                      <pre className="text-[11px] whitespace-pre-wrap break-all font-mono max-h-48 overflow-y-auto">
                        {selectedLog.errorMessage}
                      </pre>
                    </div>
                  )}
                </div>

                <div className="mt-5 flex justify-end">
                  <button
                    onClick={() => setSelectedLog(null)}
                    className="skeuo-btn-primary px-4 py-2 rounded-md"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <ToolLogsSection />
      )}
    </div>
  );
};
