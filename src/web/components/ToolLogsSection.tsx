import { Activity, Check, Copy, Globe, Search, X } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { useCopyToClipboard } from "../hooks/useCopyToClipboard";
import { apiRequest, type ToolLogItem } from "../lib/api";
import {
  Badge,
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
  Th,
  Tr,
} from "./ui";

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
      <Card className="overflow-hidden">
        <TableShell>
          <TableHead>
            <Tr className="hover:bg-transparent">
              <Th className="py-3">Timestamp</Th>
              <Th className="py-3">Client Key</Th>
              <Th className="py-3">Type</Th>
              <Th className="py-3">Engine / Target</Th>
              <Th className="py-3">Query / URL</Th>
              <Th className="py-3">Result</Th>
              <Th className="py-3">Latency</Th>
              <Th className="py-3 text-right">Status</Th>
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
                    icon={<Activity className="w-8 h-8" />}
                    title="No search or fetch logs yet"
                    action={
                      <p className="text-[11px]">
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
                const isOk = log.statusCode >= 200 && log.statusCode < 300;
                const isWarning = log.statusCode >= 400 && log.statusCode < 500;
                const isSearch = log.toolType === "search";
                return (
                  <Tr key={log.id} onClick={() => setSelectedLog(log)} className="cursor-pointer">
                    <Td className="text-fg-subtle whitespace-nowrap text-[11px]">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </Td>
                    <Td className="font-medium text-fg">
                      {log.clientKeyName || (
                        <span className="text-fg-subtle italic">Anonymous</span>
                      )}
                    </Td>
                    <Td>
                      <Badge tone={isSearch ? "info" : "brand"} className="uppercase">
                        {isSearch ? <Search className="w-3 h-3" /> : <Globe className="w-3 h-3" />}
                        {log.toolType}
                      </Badge>
                    </Td>
                    <Td>
                      <span className="font-mono text-[11px] text-fg">
                        {log.provider || (isSearch ? "search" : "fetch")}
                      </span>
                    </Td>
                    <Td className="max-w-[280px]">
                      <span
                        className="block truncate font-mono text-[11px] text-fg-subtle"
                        title={log.query || log.url || ""}
                      >
                        {log.query || log.url || "-"}
                      </span>
                    </Td>
                    <Td className="font-mono text-[11px] text-fg-subtle whitespace-nowrap">
                      {isSearch
                        ? `${log.resultCount.toLocaleString()} results`
                        : `${formatCount(log.contentLength)} chars`}
                    </Td>
                    <Td className="text-fg-subtle font-mono text-[11px]">{log.durationMs}ms</Td>
                    <Td className="text-right">
                      <Badge tone={isOk ? "success" : isWarning ? "warning" : "danger"}>
                        {log.statusCode}
                      </Badge>
                    </Td>
                  </Tr>
                );
              })
            )}
          </TableBody>
        </TableShell>
      </Card>

      {selectedLog && (
        <Modal
          open={Boolean(selectedLog)}
          onClose={() => setSelectedLog(null)}
          ariaLabel="Search & Fetch Log Detail"
          maxWidth="max-w-lg"
          className="text-xs"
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
            <IconButton
              label="Close"
              variant="ghost"
              size="sm"
              className="ml-auto"
              icon={<X className="w-3.5 h-3.5" />}
              onClick={() => setSelectedLog(null)}
            />
          </div>

          <div className="space-y-3">
            <Card className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-md bg-surface-2 border-line-subtle">
              <div className="min-w-0">
                <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                  Log ID
                </span>
                <div className="flex items-center space-x-1.5 mt-0.5">
                  <span className="font-mono text-fg break-all select-all text-xs font-semibold">
                    {selectedLog.id}
                  </span>
                  <IconButton
                    label="Copy Log ID"
                    variant="ghost"
                    size="sm"
                    icon={
                      copiedLogId ? (
                        <Check className="w-3 h-3 text-success-fg" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )
                    }
                    onClick={() => handleCopyLogId(selectedLog.id)}
                  />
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
            </Card>

            <Card className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-md bg-surface-2 border-line-subtle">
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
                  {selectedLog.provider || (selectedLog.toolType === "search" ? "search" : "fetch")}
                </span>
              </div>
            </Card>

            <Card className="p-3 rounded-md bg-surface-2 border-line-subtle">
              <span className="text-fg-subtle block text-[10px] uppercase font-semibold tracking-wider">
                {selectedLog.toolType === "search" ? "Query" : "URL"}
              </span>
              <span className="font-mono text-fg break-all block mt-0.5">
                {selectedLog.query || selectedLog.url || "-"}
              </span>
            </Card>

            <Card className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-md bg-surface-2 border-line-subtle text-center">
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
            </Card>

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
            <Button variant="primary" onClick={() => setSelectedLog(null)}>
              Close
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
};
