import { Check, Copy } from "lucide-react";
import type React from "react";
import type { TelemetryLogItem } from "../../lib/api";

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
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-scrim backdrop-blur-xs p-4"
    onClick={() => onClose()}
    onKeyDown={(e) => {
      if (e.key === "Escape") onClose();
    }}
    role="dialog"
    aria-modal="true"
    tabIndex={-1}
  >
    <div
      className="w-full max-w-lg skeuo-modal rounded-lg p-5 sm:p-6 text-xs max-h-[90vh] overflow-y-auto"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
      role="document"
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
                onClick={() => onCopyLogId(selectedLog.id)}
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
            <span className="font-mono text-fg block mt-0.5">{selectedLog.durationMs} ms</span>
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
          type="button"
          onClick={() => onClose()}
          className="skeuo-btn-primary px-4 py-2 rounded-md"
        >
          Close
        </button>
      </div>
    </div>
  </div>
);
