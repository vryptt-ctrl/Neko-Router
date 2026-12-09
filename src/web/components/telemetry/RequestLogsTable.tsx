import { Activity, Radio, Sparkles } from "lucide-react";
import type React from "react";
import type { TelemetryLogItem } from "../../lib/api";
import { Badge, Card, EmptyState, TableBody, TableHead, TableShell, Td, Th, Tr } from "../ui";

interface RequestLogsTableProps {
  logs: TelemetryLogItem[];
  onSelectLog: (log: TelemetryLogItem) => void;
}

export const RequestLogsTable: React.FC<RequestLogsTableProps> = ({ logs, onSelectLog }) => (
  <Card className="overflow-hidden">
    <TableShell>
      <TableHead>
        <Tr className="hover:bg-transparent">
          <Th className="py-3">Timestamp</Th>
          <Th className="py-3">Client Key</Th>
          <Th className="py-3">Provider & Model</Th>
          <Th className="py-3">Mode</Th>
          <Th className="py-3">Prompt</Th>
          <Th className="py-3">Cached</Th>
          <Th className="py-3">Completion</Th>
          <Th className="py-3">Total Tokens</Th>
          <Th className="py-3">Latency</Th>
          <Th className="py-3 text-right">Status</Th>
        </Tr>
      </TableHead>
      <TableBody>
        {logs.length === 0 ? (
          <Tr className="hover:bg-transparent">
            <Td colSpan={10} className="px-4 py-12 text-center text-fg-subtle">
              <EmptyState
                className="py-0"
                icon={<Activity className="w-8 h-8" />}
                title="No request telemetry recorded yet"
                action={
                  <p className="text-[11px]">
                    Send a request to{" "}
                    <code className="font-mono text-fg-muted">/v1/chat/completions</code> or{" "}
                    <code className="font-mono text-fg-muted">/v1/messages</code> to see logs here.
                  </p>
                }
              />
            </Td>
          </Tr>
        ) : (
          logs.map((log) => {
            const isOk = log.statusCode >= 200 && log.statusCode < 300;
            const isWarning = log.statusCode >= 400 && log.statusCode < 500;
            return (
              <Tr key={log.id} onClick={() => onSelectLog(log)} className="cursor-pointer">
                <Td className="text-fg-subtle whitespace-nowrap text-[11px]">
                  {new Date(log.createdAt).toLocaleTimeString()}
                </Td>
                <Td className="font-medium text-fg">
                  {log.clientKeyName || <span className="text-fg-subtle italic">Anonymous</span>}
                </Td>
                <Td>
                  <div className="flex items-center space-x-1.5">
                    <Badge
                      tone={log.provider === "openai" ? "success" : "warning"}
                      className="uppercase"
                    >
                      {log.provider}
                    </Badge>
                    <span className="font-mono text-[11px] text-fg">{log.model}</span>
                  </div>
                </Td>
                <Td>
                  {log.isStreaming ? (
                    <Badge
                      tone="info"
                      className="border-transparent bg-transparent px-0 font-medium"
                    >
                      <Radio className="w-3 h-3" />
                      Stream
                    </Badge>
                  ) : (
                    <span className="text-[10px] text-fg-subtle">JSON</span>
                  )}
                </Td>
                <Td className="font-mono text-fg-subtle">{log.promptTokens.toLocaleString()}</Td>
                <Td className="font-mono">
                  {(log.cachedTokens || 0) > 0 ? (
                    <Badge tone="success" className="text-[11px]">
                      <Sparkles className="w-3 h-3 shrink-0" />
                      {log.cachedTokens.toLocaleString()}
                    </Badge>
                  ) : (
                    <span className="text-fg-muted text-[11px]">-</span>
                  )}
                </Td>
                <Td className="font-mono text-fg-subtle">
                  {log.completionTokens.toLocaleString()}
                </Td>
                <Td className="font-mono font-semibold text-fg">
                  {log.totalTokens.toLocaleString()}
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
);
