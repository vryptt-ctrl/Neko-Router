import { Check, Copy } from "lucide-react";
import type React from "react";
import type { TelemetryLogItem } from "../../lib/api";
import { Badge, Button, Card, IconButton, Modal } from "../ui";

interface LogDetailModalProps {
  log: TelemetryLogItem;
  copiedId: boolean;
  onCopyLogId: (id: string) => void;
  onClose: () => void;
}

export const LogDetailModal: React.FC<LogDetailModalProps> = ({
  log: selectedLog,
  copiedId,
  onCopyLogId,
  onClose,
}) => (
  <Modal
    open={true}
    onClose={onClose}
    ariaLabel="Request Telemetry Detail"
    maxWidth="max-w-lg"
    className="text-xs"
  >
    <div className="flex items-center space-x-3 mb-4 pb-2 border-b border-line">
      <div className="flex items-center space-x-1.5">
        <button
          type="button"
          onClick={() => onClose()}
          className="w-3 h-3 rounded-full skeuo-btn-danger transition-colors inline-block cursor-pointer"
          title="Close"
        />
        <span className="w-3 h-3 rounded-full bg-warning-solid inline-block" />
        <span className="w-3 h-3 rounded-full bg-success-solid inline-block" />
      </div>
      <h3 className="text-sm font-bold text-fg">Request Telemetry Detail</h3>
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
                copiedId ? (
                  <Check className="w-3 h-3 text-success-fg" />
                ) : (
                  <Copy className="w-3 h-3" />
                )
              }
              onClick={() => onCopyLogId(selectedLog.id)}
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
            <Badge
              tone={selectedLog.provider === "openai" ? "success" : "warning"}
              className="uppercase"
            >
              {selectedLog.provider}
            </Badge>
            <span className="font-mono text-fg break-all">{selectedLog.model}</span>
          </div>
        </div>
      </Card>

      <Card className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-md bg-surface-2 border-line-subtle text-center">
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
      </Card>

      <Card className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-md bg-surface-2 border-line-subtle">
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
          <span className="font-mono text-fg block mt-0.5">{selectedLog.durationMs} ms</span>
        </div>
      </Card>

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
      <Button variant="primary" onClick={() => onClose()}>
        Close
      </Button>
    </div>
  </Modal>
);
