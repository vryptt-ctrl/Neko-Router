import type React from "react";
import type { RouterModelItem } from "../../lib/api";
import { formatCompact, formatContext, formatTimeAgo } from "./format";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 space-y-2">
      <h4 className="text-micro font-medium uppercase tracking-wider text-fg-subtle">{title}</h4>
      <dl className="space-y-1.5">{children}</dl>
    </section>
  );
}

function DefRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-baseline gap-2">
      <dt className="text-meta text-fg-subtle">{label}</dt>
      <dd className="min-w-0 text-body-sm text-fg-muted">{children}</dd>
    </div>
  );
}

const Num: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="font-mono tabular-nums">{children}</span>
);

export const ModelDetails: React.FC<{ model: RouterModelItem }> = ({ model }) => {
  const stats = model.summary_24h;
  return (
    <div className="space-y-4">
      <p className="max-w-prose text-meta text-fg-muted">
        {model.description || "No description available."}
      </p>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        <Section title="Model">
          <DefRow label="Router ID">
            <code className="break-all font-mono text-micro text-fg">{model.id}</code>
          </DefRow>
          <DefRow label="Root ID">
            <code className="break-all font-mono text-micro text-fg">{model.root}</code>
          </DefRow>
          <DefRow label="Provider">{model.provider}</DefRow>
          <DefRow label="Type">{model.type}</DefRow>
          <DefRow label="Context">
            <Num>{formatContext(model.context_window)}</Num>
            <span className="ml-1.5 text-micro uppercase tracking-wider text-fg-subtle">
              {model.context_source ?? "default"}
            </span>
          </DefRow>
        </Section>

        <Section title="Last 24 hours">
          <DefRow label="Requests">
            <Num>{formatCompact(stats.total_requests)}</Num>
          </DefRow>
          <DefRow label="Errors">
            <Num>{formatCompact(stats.error_requests)}</Num>
          </DefRow>
          <DefRow label="Latency">
            <Num>
              {stats.avg_latency_ms} ms avg / {stats.min_latency_ms}–{stats.max_latency_ms} ms
            </Num>
          </DefRow>
          <DefRow label="TPS">
            <Num>
              {stats.avg_tps.toFixed(1)} avg / {stats.min_tps.toFixed(1)}–{stats.max_tps.toFixed(1)}
            </Num>
          </DefRow>
          <DefRow label="Prompt">
            <Num>{formatCompact(stats.prompt_tokens)}</Num>
          </DefRow>
          <DefRow label="Completion">
            <Num>{formatCompact(stats.completion_tokens)}</Num>
          </DefRow>
          <DefRow label="Cached">
            <Num>{formatCompact(stats.cached_tokens)}</Num>
          </DefRow>
          <DefRow label="Total">
            <Num>{formatCompact(stats.total_tokens)}</Num>
          </DefRow>
        </Section>

        <Section title="All-time usage">
          <DefRow label="Requests">
            <Num>{formatCompact(model.all_time.total_requests)}</Num>
          </DefRow>
          <DefRow label="Success">
            <Num>
              {model.all_time.total_requests > 0
                ? `${model.all_time.success_rate.toFixed(1)}%`
                : "—"}
            </Num>
          </DefRow>
          <DefRow label="Avg latency">
            <Num>
              {model.all_time.avg_latency_ms > 0 ? `${model.all_time.avg_latency_ms} ms` : "—"}
            </Num>
          </DefRow>
          <DefRow label="Prompt">
            <Num>{formatCompact(model.all_time.prompt_tokens)}</Num>
          </DefRow>
          <DefRow label="Completion">
            <Num>{formatCompact(model.all_time.completion_tokens)}</Num>
          </DefRow>
          <DefRow label="Cached">
            <Num>{formatCompact(model.all_time.cached_tokens)}</Num>
          </DefRow>
          <DefRow label="Total">
            <Num>{formatCompact(model.all_time.total_tokens)}</Num>
          </DefRow>
          <DefRow label="Last request">{formatTimeAgo(model.all_time.last_request_at)}</DefRow>
        </Section>
      </div>
    </div>
  );
};
