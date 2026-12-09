import { Activity, Radio, Sparkles } from "lucide-react";
import type React from "react";
import type { TelemetryLogItem } from "../../lib/api";

interface RequestLogsTableProps {
  logs: TelemetryLogItem[];
  onSelectLog: (log: TelemetryLogItem) => void;
}

export const RequestLogsTable: React.FC<RequestLogsTableProps> = ({ logs, onSelectLog }) => (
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
                  <code className="font-mono text-fg-muted">/v1/messages</code> to see logs here.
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
                  onClick={() => onSelectLog(log)}
                  className="hover:bg-surface-3 transition-colors cursor-pointer"
                >
                  <td className="px-4 py-3 text-fg-subtle whitespace-nowrap text-[11px]">
                    {new Date(log.createdAt).toLocaleTimeString()}
                  </td>
                  <td className="px-4 py-3 font-medium text-fg">
                    {log.clientKeyName || <span className="text-fg-subtle italic">Anonymous</span>}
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
);
