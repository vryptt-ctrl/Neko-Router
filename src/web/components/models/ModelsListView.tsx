import { Boxes, Check, ChevronDown, ChevronUp, Clock, Copy } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import type { ClientKeyItem, RouterModelItem, RouterModelsResponse } from "../../lib/api";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  TableBody,
  TableHead,
  TableShell,
  Td,
  Th,
  Tr,
} from "../ui";
import { formatCompact, formatContext, formatTimeAgo } from "./format";
import { CapabilityBadges, StatusBadge } from "./ModelBadges";
import { ModelDetails } from "./ModelDetails";

const INITIAL_VISIBLE_MODELS = 50;
const SHOW_MORE_STEP = 50;

function ModelsEmptyState({
  hasNoProviders,
  hasModels,
}: {
  hasNoProviders: boolean;
  hasModels: boolean;
}) {
  return (
    <EmptyState
      className="p-0"
      icon={<Boxes className="w-8 h-8" />}
      title={hasNoProviders ? "No providers enabled for this key" : "No models found"}
      description={
        hasNoProviders
          ? "This client key has no upstream providers enabled, so it cannot access any model. Open Client Access Keys → provider permissions to enable at least one provider."
          : hasModels
            ? "No enabled models were found on the active upstream providers. Enable models in Upstream Providers first."
            : "Try clearing the search query or switching the provider filter."
      }
    />
  );
}

interface ModelMobileCardProps {
  model: RouterModelItem;
  isCopied: boolean;
  isExpanded: boolean;
  onCopy: (text: string, id: string) => void;
  onToggleExpand: (id: string) => void;
}

const ModelMobileCard = React.memo(function ModelMobileCard({
  model,
  isCopied,
  isExpanded,
  onCopy,
  onToggleExpand,
}: ModelMobileCardProps) {
  const stats = model.summary_24h;
  return (
    <div
      className="p-3.5 space-y-3"
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto 180px" }}
    >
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
          <IconButton
            variant="secondary"
            size="sm"
            label={`Copy ${model.id}`}
            onClick={() => onCopy(model.id, model.id)}
            className={
              isCopied
                ? "border-success-border bg-success-bg text-success-fg hover:bg-success-bg"
                : "text-fg-subtle hover:text-fg"
            }
            icon={isCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          />
          <IconButton
            variant="secondary"
            size="sm"
            label={isExpanded ? "Hide model details" : "Show model details"}
            aria-expanded={isExpanded}
            onClick={() => onToggleExpand(model.id)}
            icon={
              isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />
            }
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge>{model.provider}</Badge>
        <StatusBadge status={model.status} />
        <span className="text-[10px] text-fg-muted">{model.type}</span>
        <CapabilityBadges model={model} />
      </div>

      <div className="grid grid-cols-3 gap-2 text-center rounded-md bg-surface-2 border border-line px-2 py-2">
        <div>
          <div className="text-[9px] uppercase tracking-wider text-fg-muted">Requests</div>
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
});

interface ModelTableRowProps {
  model: RouterModelItem;
  isCopied: boolean;
  isRowCopied: boolean;
  isExpanded: boolean;
  onCopy: (text: string, id: string) => void;
  onToggleExpand: (id: string) => void;
}

const ModelTableRow = React.memo(function ModelTableRow({
  model,
  isCopied,
  isRowCopied,
  isExpanded,
  onCopy,
  onToggleExpand,
}: ModelTableRowProps) {
  const stats = model.summary_24h;
  return (
    <React.Fragment>
      <Tr onClick={() => onToggleExpand(model.id)} className="cursor-pointer">
        <Td className="align-top">
          <div className="flex items-start space-x-2">
            <IconButton
              variant="secondary"
              size="sm"
              label="Copy model ID"
              onClick={(e) => {
                e.stopPropagation();
                onCopy(model.id, model.id);
              }}
              className={`mt-0.5 ${
                isCopied
                  ? "border-success-border bg-success-bg text-success-fg hover:bg-success-bg"
                  : "text-fg-subtle hover:text-fg"
              }`}
              icon={isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            />
            <div className="min-w-0">
              <code className="block font-mono text-[11px] font-semibold text-fg break-all">
                {model.id}
              </code>
              <span className="block text-[10px] text-fg-subtle mt-0.5 break-all">
                {model.name}
                {model.root && model.root !== model.id ? ` · root: ${model.root}` : ""}
              </span>
            </div>
          </div>
        </Td>
        <Td className="align-top">
          <Badge>{model.provider}</Badge>
          <span className="block text-[10px] text-fg-muted mt-1">{model.type}</span>
        </Td>
        <Td className="align-top">
          <CapabilityBadges model={model} />
        </Td>
        <Td className="align-top font-mono text-[11px] text-fg-muted">
          {formatContext(model.context_window)}
        </Td>
        <Td className="align-top">
          <StatusBadge status={model.status} />
        </Td>
        <Td className="align-top text-right font-mono text-[11px]">
          {formatCompact(stats.total_requests)}
        </Td>
        <Td className="align-top text-right font-mono text-[11px]">
          {stats.total_requests > 0 ? `${stats.success_rate.toFixed(1)}%` : "—"}
        </Td>
        <Td className="align-top text-right font-mono text-[11px]">
          {stats.avg_latency_ms > 0 ? `${stats.avg_latency_ms} ms` : "—"}
        </Td>
        <Td className="align-top text-right font-mono text-[11px]">
          {stats.avg_tps > 0 ? stats.avg_tps.toFixed(1) : "—"}
        </Td>
        <Td className="align-top text-right font-mono text-[11px]">
          {formatCompact(stats.total_tokens)}
        </Td>
        <Td className="align-top text-[11px] text-fg-subtle whitespace-nowrap">
          <span className="inline-flex items-center space-x-1">
            <Clock className="w-3 h-3" />
            <span>{formatTimeAgo(stats.last_request_at)}</span>
          </span>
        </Td>
        <Td className="align-top text-right">
          <div className="inline-flex items-center space-x-1">
            <Button
              variant="secondary"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onCopy(model.id, `row-${model.id}`);
              }}
              className="text-[10px] font-semibold"
              title="Copy model ID"
            >
              {isRowCopied ? "Copied" : "Copy ID"}
            </Button>
            <IconButton
              variant="secondary"
              size="sm"
              label={isExpanded ? "Hide details" : "Show details"}
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand(model.id);
              }}
              icon={
                isExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )
              }
            />
          </div>
        </Td>
      </Tr>

      {isExpanded && (
        <Tr className="bg-surface-2 hover:bg-surface-2">
          <Td colSpan={12} className="px-5 py-4">
            <ModelDetails model={model} />
          </Td>
        </Tr>
      )}
    </React.Fragment>
  );
});

interface ModelsListViewProps {
  data: RouterModelsResponse | null;
  filteredModels: RouterModelItem[];
  hasNoProviders: boolean;
  copiedId: string | null;
  expandedId: string | null;
  selectedKey: ClientKeyItem | null;
  /** Changes whenever the search/provider/key filters change, resetting incremental rendering. */
  resetKey: string;
  onCopy: (text: string, id: string) => void;
  onToggleExpand: (id: string) => void;
}

export const ModelsListView = React.memo(function ModelsListView({
  data,
  filteredModels,
  hasNoProviders,
  copiedId,
  expandedId,
  selectedKey,
  resetKey,
  onCopy,
  onToggleExpand,
}: ModelsListViewProps) {
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_MODELS);

  // biome-ignore lint/correctness/useExhaustiveDependencies: resetKey is the filter signature; a change must reset incremental rendering.
  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_MODELS);
  }, [resetKey]);

  const visibleModels = useMemo(
    () => filteredModels.slice(0, visibleCount),
    [filteredModels, visibleCount],
  );
  const hasMore = visibleModels.length < filteredModels.length;

  return (
    <Card className="overflow-hidden">
      {/* Mobile: stacked cards (tables are unusable on narrow screens) */}
      {!isDesktop && (
        <div className="divide-y divide-line-subtle">
          {filteredModels.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <ModelsEmptyState
                hasNoProviders={hasNoProviders}
                hasModels={Boolean(data && data.models.length > 0)}
              />
            </div>
          ) : (
            visibleModels.map((model) => (
              <ModelMobileCard
                key={model.id}
                model={model}
                isCopied={copiedId === model.id}
                isExpanded={expandedId === model.id}
                onCopy={onCopy}
                onToggleExpand={onToggleExpand}
              />
            ))
          )}
        </div>
      )}

      {/* Desktop: full statistics table */}
      {isDesktop && (
        <TableShell className="[&>table]:min-w-[980px]">
          <TableHead>
            <tr>
              <Th>Model ID</Th>
              <Th>Provider</Th>
              <Th>Capabilities</Th>
              <Th>Context</Th>
              <Th>Status</Th>
              <Th className="text-right">Req 24h</Th>
              <Th className="text-right">Success</Th>
              <Th className="text-right">Latency</Th>
              <Th className="text-right">TPS</Th>
              <Th className="text-right">Tokens 24h</Th>
              <Th>Last used</Th>
              <Th className="text-right">Actions</Th>
            </tr>
          </TableHead>
          <TableBody>
            {filteredModels.length === 0 ? (
              <Tr>
                <Td colSpan={12} className="px-5 py-14 text-center">
                  <ModelsEmptyState
                    hasNoProviders={hasNoProviders}
                    hasModels={Boolean(data && data.models.length > 0)}
                  />
                </Td>
              </Tr>
            ) : (
              visibleModels.map((model) => (
                <ModelTableRow
                  key={model.id}
                  model={model}
                  isCopied={copiedId === model.id}
                  isRowCopied={copiedId === `row-${model.id}`}
                  isExpanded={expandedId === model.id}
                  onCopy={onCopy}
                  onToggleExpand={onToggleExpand}
                />
              ))
            )}
          </TableBody>
        </TableShell>
      )}

      {filteredModels.length > 0 && (
        <>
          {hasMore && (
            <div className="px-4 py-3 border-t border-line flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setVisibleCount((count) => count + SHOW_MORE_STEP)}
              >
                Show more ({filteredModels.length - visibleModels.length} remaining)
              </Button>
            </div>
          )}
          <div className="px-4 py-2.5 border-t border-line flex flex-col sm:flex-row items-center justify-between gap-1 text-[10px] text-fg-subtle">
            <span>
              Showing {visibleModels.length} of {filteredModels.length} matching model
              {filteredModels.length === 1 ? "" : "s"}
              {selectedKey ? ` accessible by “${selectedKey.name}”` : " across all providers"}
            </span>
            <span>
              Copy an ID and use it directly as the <code className="font-mono">model</code>{" "}
              parameter via the router.
            </span>
          </div>
        </>
      )}
    </Card>
  );
});
