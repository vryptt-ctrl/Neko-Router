import type React from "react";
import type { RouterModelItem } from "../../lib/api";
import { formatCompact, formatContext, formatTimeAgo } from "./format";

export const ModelDetails: React.FC<{ model: RouterModelItem }> = ({ model }) => {
  const stats = model.summary_24h;
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[11px]">
      <div className="space-y-1.5">
        <div className="text-[10px] font-bold tracking-wider uppercase text-fg-muted">
          Model Information
        </div>
        <p className="text-fg-muted">{model.description || "No description available."}</p>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1">
          <span className="text-fg-muted">Router ID</span>
          <code className="font-mono text-fg break-all">{model.id}</code>
          <span className="text-fg-muted">Root ID</span>
          <code className="font-mono text-fg break-all">{model.root}</code>
          <span className="text-fg-muted">Provider</span>
          <span>{model.provider}</span>
          <span className="text-fg-muted">Type</span>
          <span>{model.type}</span>
          <span className="text-fg-muted">Context window</span>
          <span>
            {formatContext(model.context_window)} tokens
            <span className="ml-1 text-[10px] uppercase tracking-wide text-fg-muted">
              {model.context_source ?? "default"}
            </span>
          </span>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="text-[10px] font-bold tracking-wider uppercase text-fg-muted">
          Last 24 Hours
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1">
          <span className="text-fg-muted">Requests</span>
          <span className="font-mono">{formatCompact(stats.total_requests)}</span>
          <span className="text-fg-muted">Errors</span>
          <span className="font-mono">{formatCompact(stats.error_requests)}</span>
          <span className="text-fg-muted">Latency</span>
          <span className="font-mono">
            {stats.avg_latency_ms} ms avg / {stats.min_latency_ms}–{stats.max_latency_ms} ms
          </span>
          <span className="text-fg-muted">TPS</span>
          <span className="font-mono">
            {stats.avg_tps.toFixed(1)} avg / {stats.min_tps.toFixed(1)}–{stats.max_tps.toFixed(1)}
          </span>
          <span className="text-fg-muted">Prompt tokens</span>
          <span className="font-mono">{formatCompact(stats.prompt_tokens)}</span>
          <span className="text-fg-muted">Completion tokens</span>
          <span className="font-mono">{formatCompact(stats.completion_tokens)}</span>
          <span className="text-fg-muted">Cached tokens</span>
          <span className="font-mono">{formatCompact(stats.cached_tokens)}</span>
          <span className="text-fg-muted">Total tokens</span>
          <span className="font-mono">{formatCompact(stats.total_tokens)}</span>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="text-[10px] font-bold tracking-wider uppercase text-fg-muted">
          All-Time Usage
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1">
          <span className="text-fg-muted">Requests</span>
          <span className="font-mono">{formatCompact(model.all_time.total_requests)}</span>
          <span className="text-fg-muted">Success rate</span>
          <span className="font-mono">
            {model.all_time.total_requests > 0 ? `${model.all_time.success_rate.toFixed(1)}%` : "—"}
          </span>
          <span className="text-fg-muted">Avg latency</span>
          <span className="font-mono">
            {model.all_time.avg_latency_ms > 0 ? `${model.all_time.avg_latency_ms} ms` : "—"}
          </span>
          <span className="text-fg-muted">Prompt tokens</span>
          <span className="font-mono">{formatCompact(model.all_time.prompt_tokens)}</span>
          <span className="text-fg-muted">Completion tokens</span>
          <span className="font-mono">{formatCompact(model.all_time.completion_tokens)}</span>
          <span className="text-fg-muted">Cached tokens</span>
          <span className="font-mono">{formatCompact(model.all_time.cached_tokens)}</span>
          <span className="text-fg-muted">Total tokens</span>
          <span className="font-mono">{formatCompact(model.all_time.total_tokens)}</span>
          <span className="text-fg-muted">Last request</span>
          <span>{formatTimeAgo(model.all_time.last_request_at)}</span>
        </div>
      </div>
    </div>
  );
};
