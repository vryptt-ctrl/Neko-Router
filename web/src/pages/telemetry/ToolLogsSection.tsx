import { Activity, Check, Copy, Globe, Search } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  Modal,
  SkeletonRows,
  TableBody,
  TableHead,
  TableShell,
  Td,
  TdNumeric,
  Th,
  ThNumeric,
  Tr,
} from "../../components/ui";
import { useAutoRefresh } from "../../hooks/useAutoRefresh";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { apiRequest, type ToolLogItem } from "../../lib/api";

function formatCount(value: number): string {
  if (!value) return "0";
  if (value < 1000) return value.toLocaleString();
  return `${(value / 1000).toFixed(1)}k`;
}

function statusTone(statusCode: number): { dot: string; text: string } {
  if (statusCode >= 200 && statusCode < 300) {
    return { dot: "bg-success-solid", text: "text-success-fg" };
  }
  if (statusCode >= 400 && statusCode < 500) {
    return { dot: "bg-warning-solid", text: "text-warning-fg" };
  }
  return { dot: "bg-danger-solid", text: "text-danger-fg" };
}

const DefRow: React.FC<{ label: string; className?: string; children: React.ReactNode }> = ({
  label,
  className,
  children,
}) => (
  <div className={`min-w-0 ${className ?? ""}`}>
    <dt className="text-micro uppercase tracking-wider text-fg-subtle">{label}</dt>
    <dd className="mt-0.5 min-w-0 text-meta text-fg-muted">{children}</dd>
  </div>
);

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

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey deliberately triggers an immediate reload when the parent requests a refresh; loadLogs is stable.
  useEffect(() => {
    loadLogs();
  }, [refreshKey, loadLogs]);

  useAutoRefresh(loadLogs, 8000);

  const { copied: copiedLogId, copy: copyLogId } = useCopyToClipboard<boolean>();
  const handleCopyLogId = (id: string) => copyLogId(id, true);

  const selectedTone = selectedLog ? statusTone(selectedLog.statusCode) : null;

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <TableShell className="[&>table]:min-w-[880px]">
          <TableHead>
            <Tr className="hover:bg-transparent">
              <Th>Timestamp</Th>
              <Th>Client key</Th>
              <Th>Type</Th>
              <Th>Engine / target</Th>
              <Th>Query / URL</Th>
              <ThNumeric>Result</ThNumeric>
              <ThNumeric>Duration</ThNumeric>
              <Th className="text-right">Status</Th>
            </Tr>
          </TableHead>
          <TableBody>
            {loading && logs.length === 0 ? (
              <Tr className="hover:bg-transparent">
                <Td colSpan={8}>
                  <div aria-busy="true">
                    <SkeletonRows rows={5} />
                  </div>
                </Td>
              </Tr>
            ) : logs.length === 0 ? (
              <Tr className="hover:bg-transparent">
                <Td colSpan={8} className="px-4 py-12 text-center text-fg-subtle">
                  <EmptyState
                    className="py-0"
                    icon={<Activity className="h-8 w-8" />}
                    title="No search or fetch logs yet"
                    action={
                      <p className="text-meta">
                        Call <code className="font-mono text-fg-muted">/v1/tools/search</code> or{" "}
                        <code className="font-mono text-fg-muted">/v1/tools/fetch</code> to see
                        activity here.
                      </p>
                    }
                  />
                </Td>
              </Tr>
            ) : (
              logs.map((log) => {
                const tone = statusTone(log.statusCode);
                const isSearch = log.toolType === "search";
                return (
                  <Tr
                    key={log.id}
                    onClick={() => setSelectedLog(log)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedLog(log);
                      }
                    }}
                    tabIndex={0}
                    className="h-11 cursor-pointer"
                  >
                    <Td className="whitespace-nowrap font-mono text-micro text-fg-subtle">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </Td>
                    <Td className="text-meta text-fg-muted">
                      {log.clientKeyName || (
                        <span className="italic text-fg-subtle">Anonymous</span>
                      )}
                    </Td>
                    <Td>
                      <span className="inline-flex items-center gap-1 text-micro text-fg-muted">
                        {isSearch ? <Search className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
                        {log.toolType}
                      </span>
                    </Td>
                    <Td>
                      <code className="font-mono text-micro text-fg">
                        {log.provider || (isSearch ? "search" : "fetch")}
                      </code>
                    </Td>
                    <Td className="max-w-[280px]">
                      <span
                        className="block truncate font-mono text-micro text-fg-subtle"
                        title={log.query || log.url || ""}
                      >
                        {log.query || log.url || "-"}
                      </span>
                    </Td>
                    <TdNumeric className="whitespace-nowrap text-fg-subtle">
                      {isSearch
                        ? `${log.resultCount.toLocaleString()} results`
                        : `${formatCount(log.contentLength)} chars`}
                    </TdNumeric>
                    <TdNumeric className="text-fg-subtle">{log.durationMs} ms</TdNumeric>
                    <Td className="text-right">
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono text-micro tabular-nums ${tone.text}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                        {log.statusCode}
                      </span>
                    </Td>
                  </Tr>
                );
              })
            )}
          </TableBody>
        </TableShell>
      </Card>

      {selectedLog && selectedTone && (
        <Modal
          open={Boolean(selectedLog)}
          onClose={() => setSelectedLog(null)}
          title="Search & fetch log detail"
          maxWidth="max-w-lg"
          footer={
            <Button variant="secondary" onClick={() => setSelectedLog(null)}>
              Close
            </Button>
          }
        >
          <div className="space-y-4">
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <DefRow label="Log ID" className="sm:col-span-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <code className="min-w-0 break-all font-mono text-micro text-fg">
                    {selectedLog.id}
                  </code>
                  <IconButton
                    label="Copy log ID"
                    variant="ghost"
                    size="sm"
                    icon={
                      copiedLogId ? (
                        <Check className="h-3 w-3 text-success-fg" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )
                    }
                    onClick={() => handleCopyLogId(selectedLog.id)}
                  />
                </div>
              </DefRow>
              <DefRow label="Timestamp">
                <span className="font-mono text-micro">
                  {new Date(selectedLog.createdAt).toLocaleString()}
                </span>
              </DefRow>
              <DefRow label="Type">
                <span className="capitalize">{selectedLog.toolType}</span>
              </DefRow>
              <DefRow label="Engine / target">
                <code className="font-mono text-micro">
                  {selectedLog.provider || (selectedLog.toolType === "search" ? "search" : "fetch")}
                </code>
              </DefRow>
              <DefRow label="Client key">{selectedLog.clientKeyName || "Anonymous"}</DefRow>
              <DefRow label="Status">
                <span
                  className={`inline-flex items-center gap-1.5 font-mono text-micro ${selectedTone.text}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${selectedTone.dot}`} />
                  {selectedLog.statusCode}
                </span>
              </DefRow>
              <DefRow label="Duration">
                <span className="font-mono tabular-nums">{selectedLog.durationMs} ms</span>
              </DefRow>
              <DefRow label={selectedLog.toolType === "search" ? "Results" : "Chars"}>
                <span className="font-mono tabular-nums">
                  {selectedLog.toolType === "search"
                    ? selectedLog.resultCount.toLocaleString()
                    : selectedLog.contentLength.toLocaleString()}
                </span>
              </DefRow>
            </dl>

            <dl className="rounded-control border border-line bg-surface-2 p-3">
              <DefRow label={selectedLog.toolType === "search" ? "Query" : "URL"}>
                <span className="break-all font-mono text-micro">
                  {selectedLog.query || selectedLog.url || "-"}
                </span>
              </DefRow>
            </dl>

            {selectedLog.errorMessage && (
              <div className="rounded-control border border-danger-border bg-danger-bg p-3 text-danger-fg">
                <div className="text-micro uppercase tracking-wider">Error</div>
                <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-micro">
                  {selectedLog.errorMessage}
                </pre>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};
