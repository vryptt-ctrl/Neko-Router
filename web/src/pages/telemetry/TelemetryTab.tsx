import { Activity, Search } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, PageHeader, Skeleton, SkeletonRows } from "../../components/ui";
import { useAutoRefresh } from "../../hooks/useAutoRefresh";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { apiRequest, type TelemetryLogItem } from "../../lib/api";
import { LogDetailModal } from "./LogDetailModal";
import { RequestLogsTable } from "./RequestLogsTable";
import { ToolLogsSection } from "./ToolLogsSection";

export const TelemetryTab: React.FC = () => {
  const [logs, setLogs] = useState<TelemetryLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedLog, setSelectedLog] = useState<TelemetryLogItem | null>(null);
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

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ logs: TelemetryLogItem[] }>("/api/telemetry/logs?limit=50");
      setLogs(data.logs);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  useAutoRefresh(loadLogs, 8000);

  const { copied: copiedId, copy: copyLogId } = useCopyToClipboard<boolean>();

  if (loading && logs.length === 0 && activeSection === "requests") {
    return (
      <div aria-busy="true" className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-6 w-52" />
          <Skeleton className="h-3 w-80" />
        </div>

        <Card className="overflow-hidden">
          <div className="flex items-center gap-4 border-b border-line bg-surface-2 px-4 py-3">
            {Array.from({ length: 8 }, (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static decorative placeholders, never reordered.
              <Skeleton key={index} className="h-2.5 flex-1" />
            ))}
          </div>
          <div className="p-4">
            <SkeletonRows rows={8} />
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live Telemetry"
        description="Inspect AI request telemetry plus search and fetch tool activity."
        actions={
          <div className="inline-flex items-center gap-0.5 rounded-control border border-line bg-surface-2 p-0.5">
            {(["requests", "tools"] as const).map((section) => {
              const active = activeSection === section;
              return (
                <Button
                  key={section}
                  size="sm"
                  variant="ghost"
                  aria-pressed={active}
                  onClick={() => setActiveSectionPersisted(section)}
                  className={
                    active
                      ? "bg-surface-4 text-fg hover:bg-surface-4"
                      : "text-fg-subtle hover:text-fg"
                  }
                >
                  {section === "requests" ? (
                    <Activity className="h-3 w-3" />
                  ) : (
                    <Search className="h-3 w-3" />
                  )}
                  {section === "requests" ? "Request logs" : "Search & fetch"}
                </Button>
              );
            })}
          </div>
        }
      />

      {activeSection === "requests" ? (
        <>
          <RequestLogsTable logs={logs} onSelectLog={setSelectedLog} />

          {selectedLog && (
            <LogDetailModal
              log={selectedLog}
              copiedId={Boolean(copiedId)}
              onCopyLogId={(id) => copyLogId(id, true)}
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
