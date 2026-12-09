import { Boxes, Check, ChevronDown, ChevronUp, Clock, Copy } from "lucide-react";
import React from "react";
import type { ClientKeyItem, RouterModelItem, RouterModelsResponse } from "../../lib/api";
import { formatCompact, formatContext, formatTimeAgo } from "./format";
import { CapabilityBadges, STATUS_DOT, STATUS_STYLES, StatusBadge } from "./ModelBadges";
import { ModelDetails } from "./ModelDetails";

function ModelsEmptyState({
  hasNoProviders,
  hasModels,
}: {
  hasNoProviders: boolean;
  hasModels: boolean;
}) {
  return (
    <>
      <Boxes className="w-8 h-8 mx-auto mb-2 opacity-40" />
      <p className="font-medium text-fg-muted">
        {hasNoProviders ? "No providers enabled for this key" : "No models found"}
      </p>
      <p className="text-[11px] text-fg-subtle mt-1 max-w-md mx-auto">
        {hasNoProviders
          ? "This client key has no upstream providers enabled, so it cannot access any model. Open Client Access Keys → provider permissions to enable at least one provider."
          : hasModels
            ? "No enabled models were found on the active upstream providers. Enable models in Upstream Providers first."
            : "Try clearing the search query or switching the provider filter."}
      </p>
    </>
  );
}

interface ModelsListViewProps {
  data: RouterModelsResponse | null;
  filteredModels: RouterModelItem[];
  hasNoProviders: boolean;
  copiedId: string | null;
  expandedId: string | null;
  selectedKey: ClientKeyItem | null;
  onCopy: (text: string, id: string) => void;
  onToggleExpand: (id: string) => void;
}

export const ModelsListView: React.FC<ModelsListViewProps> = ({
  data,
  filteredModels,
  hasNoProviders,
  copiedId,
  expandedId,
  selectedKey,
  onCopy,
  onToggleExpand,
}) => {
  return (
    <div className="skeuo-card overflow-hidden">
      {/* Mobile: stacked cards (tables are unusable on narrow screens) */}
      <div className="lg:hidden divide-y divide-line-subtle">
        {filteredModels.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <ModelsEmptyState
              hasNoProviders={hasNoProviders}
              hasModels={Boolean(data && data.models.length > 0)}
            />
          </div>
        ) : (
          filteredModels.map((model) => {
            const isCopied = copiedId === model.id;
            const isExpanded = expandedId === model.id;
            const stats = model.summary_24h;
            return (
              <div key={model.id} className="p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <code className="block font-mono text-[11px] font-semibold text-fg break-all whitespace-normal">
                      {model.id}
                    </code>
                    <p className="text-[10px] text-fg-subtle mt-0.5 break-words">
                      {model.name}
                      {model.root && model.root !== model.id ? ` · root: ${model.root}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Copy ${model.id}`}
                      onClick={() => onCopy(model.id, model.id)}
                      className={`p-1.5 rounded border transition-colors cursor-pointer ${isCopied ? "border-success-border bg-success-bg text-success-fg" : "border-line text-fg-subtle hover:text-fg hover:bg-surface-3"}`}
                    >
                      {isCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      aria-label={isExpanded ? "Hide model details" : "Show model details"}
                      aria-expanded={isExpanded}
                      onClick={() => onToggleExpand(model.id)}
                      className="p-1.5 rounded skeuo-btn cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-line bg-surface-3 text-[10px] font-medium text-fg-muted">
                    {model.provider}
                  </span>
                  <StatusBadge status={model.status} />
                  <span className="text-[10px] text-fg-muted">{model.type}</span>
                  <CapabilityBadges model={model} />
                </div>

                <div className="grid grid-cols-3 gap-2 text-center rounded-md bg-surface-2 border border-line px-2 py-2">
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-fg-muted">
                      Requests
                    </div>
                    <div className="font-mono text-xs font-semibold text-fg">
                      {formatCompact(stats.total_requests)}
                    </div>
                  </div>
                  <div className="border-x border-line">
                    <div className="text-[9px] uppercase tracking-wider text-fg-muted">Latency</div>
                    <div className="font-mono text-xs font-semibold text-fg">
                      {stats.avg_latency_ms > 0 ? `${stats.avg_latency_ms} ms` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-fg-muted">Tokens</div>
                    <div className="font-mono text-xs font-semibold text-fg">
                      {formatCompact(stats.total_tokens)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] text-fg-subtle">
                  <span>
                    Success{" "}
                    <span className="font-mono text-fg">
                      {stats.total_requests > 0 ? `${stats.success_rate.toFixed(1)}%` : "—"}
                    </span>
                  </span>
                  <span>
                    TPS{" "}
                    <span className="font-mono text-fg">
                      {stats.avg_tps > 0 ? stats.avg_tps.toFixed(1) : "—"}
                    </span>
                  </span>
                  <span className="inline-flex items-center space-x-1">
                    <Clock className="w-3 h-3" />
                    <span>{formatTimeAgo(stats.last_request_at)}</span>
                  </span>
                </div>

                {isExpanded && (
                  <div className="pt-3 border-t border-line">
                    <ModelDetails model={model} />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Desktop: full statistics table */}
      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[980px]">
          <thead className="border-b border-line bg-surface-2 text-fg-subtle font-medium">
            <tr>
              <th className="px-4 py-3">Model ID</th>
              <th className="px-4 py-3">Provider</th>
              <th className="px-4 py-3">Capabilities</th>
              <th className="px-4 py-3">Context</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Req 24h</th>
              <th className="px-4 py-3 text-right">Success</th>
              <th className="px-4 py-3 text-right">Latency</th>
              <th className="px-4 py-3 text-right">TPS</th>
              <th className="px-4 py-3 text-right">Tokens 24h</th>
              <th className="px-4 py-3">Last used</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle text-fg-muted">
            {filteredModels.length === 0 ? (
              <tr>
                <td colSpan={12} className="px-5 py-14 text-center">
                  <ModelsEmptyState
                    hasNoProviders={hasNoProviders}
                    hasModels={Boolean(data && data.models.length > 0)}
                  />
                </td>
              </tr>
            ) : (
              filteredModels.map((model) => {
                const isCopied = copiedId === model.id;
                const isExpanded = expandedId === model.id;
                const stats = model.summary_24h;
                return (
                  <React.Fragment key={model.id}>
                    <tr
                      onClick={() => onToggleExpand(model.id)}
                      className="hover:bg-surface-3 transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3 align-top">
                        <div className="flex items-start space-x-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onCopy(model.id, model.id);
                            }}
                            className={`mt-0.5 p-1 rounded border transition-colors cursor-pointer ${isCopied ? "border-success-border bg-success-bg text-success-fg" : "border-line text-fg-subtle hover:text-fg hover:bg-surface-3"}`}
                            title="Copy model ID"
                          >
                            {isCopied ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <div className="min-w-0">
                            <code className="block font-mono text-[11px] font-semibold text-fg break-all">
                              {model.id}
                            </code>
                            <span className="block text-[10px] text-fg-subtle mt-0.5 break-all">
                              {model.name}
                              {model.root && model.root !== model.id
                                ? ` · root: ${model.root}`
                                : ""}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-line bg-surface-3 text-[10px] font-medium text-fg-muted">
                          {model.provider}
                        </span>
                        <span className="block text-[10px] text-fg-muted mt-1">{model.type}</span>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <CapabilityBadges model={model} />
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-[11px] text-fg-muted">
                        {formatContext(model.context_window)}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold capitalize ${STATUS_STYLES[model.status] || STATUS_STYLES.idle}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[model.status] || STATUS_DOT.idle}`}
                          />
                          <span>{model.status}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top text-right font-mono text-[11px]">
                        {formatCompact(stats.total_requests)}
                      </td>
                      <td className="px-4 py-3 align-top text-right font-mono text-[11px]">
                        {stats.total_requests > 0 ? `${stats.success_rate.toFixed(1)}%` : "—"}
                      </td>
                      <td className="px-4 py-3 align-top text-right font-mono text-[11px]">
                        {stats.avg_latency_ms > 0 ? `${stats.avg_latency_ms} ms` : "—"}
                      </td>
                      <td className="px-4 py-3 align-top text-right font-mono text-[11px]">
                        {stats.avg_tps > 0 ? stats.avg_tps.toFixed(1) : "—"}
                      </td>
                      <td className="px-4 py-3 align-top text-right font-mono text-[11px]">
                        {formatCompact(stats.total_tokens)}
                      </td>
                      <td className="px-4 py-3 align-top text-[11px] text-fg-subtle whitespace-nowrap">
                        <span className="inline-flex items-center space-x-1">
                          <Clock className="w-3 h-3" />
                          <span>{formatTimeAgo(stats.last_request_at)}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top text-right">
                        <div className="inline-flex items-center space-x-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onCopy(model.id, `row-${model.id}`);
                            }}
                            className="px-2 py-1 rounded skeuo-btn text-[10px] font-semibold cursor-pointer"
                            title="Copy model ID"
                          >
                            {copiedId === `row-${model.id}` ? "Copied" : "Copy ID"}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleExpand(model.id);
                            }}
                            className="p-1 rounded skeuo-btn cursor-pointer"
                            title={isExpanded ? "Hide details" : "Show details"}
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-surface-2">
                        <td colSpan={12} className="px-5 py-4">
                          <ModelDetails model={model} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {filteredModels.length > 0 && (
        <div className="px-4 py-2.5 border-t border-line flex flex-col sm:flex-row items-center justify-between gap-1 text-[10px] text-fg-subtle">
          <span>
            Showing {filteredModels.length} of {data?.models.length || 0} model
            {(data?.models.length || 0) === 1 ? "" : "s"}
            {selectedKey ? ` accessible by “${selectedKey.name}”` : " across all providers"}
          </span>
          <span>
            Copy an ID and use it directly as the <code className="font-mono">model</code> parameter
            via the router.
          </span>
        </div>
      )}
    </div>
  );
};
