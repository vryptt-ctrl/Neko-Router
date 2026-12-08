import { Activity, Loader2, Search } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { apiRequest, type TelemetryLogItem } from "../lib/api";
import { ToolLogsSection } from "./ToolLogsSection";
import { LogDetailModal } from "./telemetry/LogDetailModal";
import { RequestLogsTable } from "./telemetry/RequestLogsTable";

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
          <RequestLogsTable logs={logs} onSelectLog={setSelectedLog} />

          {/* Log Detail Drawer / Modal */}
          {selectedLog && (
            <LogDetailModal
              log={selectedLog}
              copiedId={copiedId}
              onCopyLogId={handleCopyLogId}
              onClose={() => setSelectedLog(null)}
            />
          )}
        </>
      ) : (
        <ToolLogsSection />
      )}
    </div>
  );
};
