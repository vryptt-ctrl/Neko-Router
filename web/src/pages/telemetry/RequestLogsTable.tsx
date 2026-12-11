import { Activity, Radio } from "lucide-react";
import { memo, useEffect, useState } from "react";
import {
  Button,
  Card,
  EmptyState,
  TableBody,
  TableHead,
  TableShell,
  Td,
  TdNumeric,
  Th,
  ThNumeric,
  Tr,
} from "../../components/ui";
import type { TelemetryLogItem } from "../../lib/api";

const LOGS_PER_PAGE = 25;

function statusTone(statusCode: number): { dot: string; text: string } {
  if (statusCode >= 200 && statusCode < 300) {
    return { dot: "bg-success-solid", text: "text-success-fg" };
  }
  if (statusCode >= 400 && statusCode < 500) {
    return { dot: "bg-warning-solid", text: "text-warning-fg" };
  }
  return { dot: "bg-danger-solid", text: "text-danger-fg" };
}

interface RequestLogRowProps {
  log: TelemetryLogItem;
  onSelectLog: (log: TelemetryLogItem) => void;
}

const RequestLogRow = memo(function RequestLogRow({ log, onSelectLog }: RequestLogRowProps) {
  const tone = statusTone(log.statusCode);
  const cached = log.cachedTokens || 0;
  return (
    <Tr
      onClick={() => onSelectLog(log)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelectLog(log);
        }
      }}
      tabIndex={0}
      className="h-11 cursor-pointer"
    >
      <Td className="whitespace-nowrap font-mono text-micro text-fg-subtle">
        {new Date(log.createdAt).toLocaleTimeString()}
      </Td>
      <Td className="text-meta text-fg-muted">
        {log.clientKeyName || <span className="italic text-fg-subtle">Anonymous</span>}
      </Td>
      <Td>
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-micro uppercase tracking-wider text-fg-subtle">
            {log.provider}
          </span>
          <code className="truncate font-mono text-micro text-fg" title={log.model}>
            {log.model}
          </code>
        </div>
      </Td>
      <Td>
        {log.isStreaming ? (
          <span className="inline-flex items-center gap-1 text-micro text-info-fg">
            <Radio className="h-3 w-3" />
            stream
          </span>
        ) : (
          <span className="text-micro text-fg-subtle">json</span>
        )}
      </Td>
      <TdNumeric className="text-fg-muted">{log.promptTokens.toLocaleString()}</TdNumeric>
      <TdNumeric className={cached > 0 ? "text-success-fg" : "text-fg-subtle"}>
        {cached > 0 ? cached.toLocaleString() : "–"}
      </TdNumeric>
      <TdNumeric className="text-fg-muted">{log.completionTokens.toLocaleString()}</TdNumeric>
      <TdNumeric className="font-semibold text-fg">{log.totalTokens.toLocaleString()}</TdNumeric>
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
});

interface RequestLogsTableProps {
  logs: TelemetryLogItem[];
  onSelectLog: (log: TelemetryLogItem) => void;
}

export const RequestLogsTable = memo(function RequestLogsTable({
  logs,
  onSelectLog,
}: RequestLogsTableProps) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(logs.length / LOGS_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const startIndex = (currentPage - 1) * LOGS_PER_PAGE;
  const pageLogs = logs.slice(startIndex, startIndex + LOGS_PER_PAGE);

  // Polling can shrink the list; keep the stored page in range without jumping to page 1.
  useEffect(() => {
    setPage((prev) => Math.min(prev, pageCount));
  }, [pageCount]);

  return (
    <Card className="overflow-hidden">
      <TableShell className="[&>table]:min-w-[920px]">
        <TableHead>
          <Tr className="hover:bg-transparent">
            <Th>Timestamp</Th>
            <Th>Client key</Th>
            <Th>Provider / model</Th>
            <Th>Mode</Th>
            <ThNumeric>Prompt</ThNumeric>
            <ThNumeric>Cached</ThNumeric>
            <ThNumeric>Completion</ThNumeric>
            <ThNumeric>Total</ThNumeric>
            <ThNumeric>Latency</ThNumeric>
            <Th className="text-right">Status</Th>
          </Tr>
        </TableHead>
        <TableBody>
          {logs.length === 0 ? (
            <Tr className="hover:bg-transparent">
              <Td colSpan={10} className="px-4 py-12 text-center text-fg-subtle">
                <EmptyState
                  className="py-0"
                  icon={<Activity className="h-8 w-8" />}
                  title="No request telemetry recorded yet"
                  action={
                    <p className="text-meta">
                      Send a request to{" "}
                      <code className="font-mono text-fg-muted">/v1/chat/completions</code> or{" "}
                      <code className="font-mono text-fg-muted">/v1/messages</code> to see logs
                      here.
                    </p>
                  }
                />
              </Td>
            </Tr>
          ) : (
            pageLogs.map((log) => (
              <RequestLogRow key={log.id} log={log} onSelectLog={onSelectLog} />
            ))
          )}
        </TableBody>
      </TableShell>
      {logs.length > 0 && (
        <div className="flex flex-col items-center justify-between gap-2 border-t border-line px-4 py-2.5 text-micro text-fg-subtle sm:flex-row">
          <span className="tabular-nums">
            Showing {startIndex + 1}–{Math.min(startIndex + LOGS_PER_PAGE, logs.length)} of{" "}
            {logs.length} logs
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPage(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1}
            >
              Prev
            </Button>
            <span className="font-mono tabular-nums">
              Page {currentPage} / {pageCount}
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPage(Math.min(pageCount, currentPage + 1))}
              disabled={currentPage >= pageCount}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
});
