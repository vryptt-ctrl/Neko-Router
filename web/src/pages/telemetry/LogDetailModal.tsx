import { Check, Copy } from "lucide-react";
import type React from "react";
import { Button, cn, IconButton, Modal } from "../../components/ui";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import type { TelemetryLogItem } from "../../lib/api";

interface LogDetailModalProps {
  log: TelemetryLogItem;
  copiedId: boolean;
  onCopyLogId: (id: string) => void;
  onClose: () => void;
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
  <div className={cn("min-w-0", className)}>
    <dt className="text-micro uppercase tracking-wider text-fg-subtle">{label}</dt>
    <dd className="mt-0.5 min-w-0 text-meta text-fg-muted">{children}</dd>
  </div>
);

const Num: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className,
}) => <span className={cn("font-mono tabular-nums", className)}>{children}</span>;

export const LogDetailModal: React.FC<LogDetailModalProps> = ({
  log: selectedLog,
  copiedId,
  onCopyLogId,
  onClose,
}) => {
  const { copied: copiedJson, copy: copyJson } = useCopyToClipboard<boolean>();
  const tone = statusTone(selectedLog.statusCode);
  const rawJson = JSON.stringify(selectedLog, null, 2);

  return (
    <Modal
      open={true}
      onClose={onClose}
      title="Request telemetry detail"
      maxWidth="max-w-2xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-5">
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
                  copiedId ? (
                    <Check className="h-3 w-3 text-success-fg" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )
                }
                onClick={() => onCopyLogId(selectedLog.id)}
              />
            </div>
          </DefRow>
          <DefRow label="Timestamp">
            <span className="font-mono text-micro">
              {new Date(selectedLog.createdAt).toLocaleString()}
            </span>
          </DefRow>
          <DefRow label="Endpoint">
            <code className="break-all font-mono text-micro">{selectedLog.endpoint}</code>
          </DefRow>
          <DefRow label="Provider">{selectedLog.provider}</DefRow>
          <DefRow label="Model">
            <code className="break-all font-mono text-micro">{selectedLog.model}</code>
          </DefRow>
          <DefRow label="Client key">{selectedLog.clientKeyName || "Anonymous"}</DefRow>
          <DefRow label="Status">
            <span className={`inline-flex items-center gap-1.5 font-mono text-micro ${tone.text}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
              {selectedLog.statusCode}
            </span>
          </DefRow>
        </dl>

        <dl className="grid grid-cols-2 gap-3 rounded-control border border-line bg-surface-2 p-3 sm:grid-cols-4">
          <DefRow label="Prompt">
            <Num>{selectedLog.promptTokens.toLocaleString()}</Num>
          </DefRow>
          <DefRow label="Cached">
            <Num className="text-success-fg">
              {(selectedLog.cachedTokens || 0).toLocaleString()}
            </Num>
          </DefRow>
          <DefRow label="Completion">
            <Num>{selectedLog.completionTokens.toLocaleString()}</Num>
          </DefRow>
          <DefRow label="Total">
            <Num className="font-semibold text-fg">{selectedLog.totalTokens.toLocaleString()}</Num>
          </DefRow>
        </dl>

        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <DefRow label="Latency">
            <Num>{selectedLog.durationMs} ms</Num>
          </DefRow>
          <DefRow label="Mode">{selectedLog.isStreaming ? "stream" : "json"}</DefRow>
        </dl>

        {selectedLog.errorMessage && (
          <div className="rounded-control border border-danger-border bg-danger-bg p-3 text-danger-fg">
            <div className="text-micro uppercase tracking-wider">Upstream error</div>
            <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-micro">
              {selectedLog.errorMessage}
            </pre>
          </div>
        )}

        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-micro uppercase tracking-wider text-fg-subtle">Raw JSON</h3>
            <Button variant="ghost" size="sm" onClick={() => copyJson(rawJson, true)}>
              {copiedJson ? (
                <Check className="h-3 w-3 text-success-fg" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedJson ? "Copied" : "Copy"}
            </Button>
          </div>
          <pre className="max-h-64 overflow-auto rounded-control border border-line bg-canvas p-3 font-mono text-micro leading-relaxed text-fg-muted">
            {rawJson}
          </pre>
        </section>
      </div>
    </Modal>
  );
};
