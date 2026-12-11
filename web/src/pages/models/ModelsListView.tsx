import { Boxes, Check, ChevronDown, ChevronUp, Clock, Copy } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  TableBody,
  TableHead,
  TableShell,
  Td,
  TdNumeric,
  Th,
  ThNumeric,
  Tr,
} from "../../components/ui";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import type { ClientKeyItem, RouterModelItem, RouterModelsResponse } from "../../lib/api";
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
      icon={<Boxes className="h-8 w-8" />}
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
      className="space-y-3 p-3.5"
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto 180px" }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <code className="block break-all font-mono text-micro font-semibold text-fg">
            {model.id}
          </code>
          <p className="mt-0.5 break-words text-micro text-fg-subtle">
            {model.name}
            {model.root && model.root !== model.id ? ` · root: ${model.root}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            variant="ghost"
            size="sm"
            label={`Copy ${model.id}`}
            onClick={() => onCopy(model.id, model.id)}
            className={isCopied ? "text-success-fg" : "text-fg-subtle hover:text-fg"}
            icon={isCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          />
          <IconButton
            variant="ghost"
            size="sm"
            label={isExpanded ? "Hide model details" : "Show model details"}
            aria-expanded={isExpanded}
            onClick={() => onToggleExpand(model.id)}
            icon={
              isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />
            }
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-meta text-fg-muted">{model.provider}</span>
        <StatusBadge status={model.status} />
        <span className="text-micro text-fg-subtle">{model.type}</span>
        <CapabilityBadges model={model} />
      </div>

      <dl className="grid grid-cols-3 divide-x divide-line rounded-control border border-line bg-surface-2 py-2 text-center">
        <div className="px-2">
          <dt className="text-micro uppercase tracking-wider text-fg-subtle">Requests</dt>
          <dd className="font-mono text-meta font-semibold tabular-nums text-fg">
            {formatCompact(stats.total_requests)}
          </dd>
        </div>
        <div className="px-2">
          <dt className="text-micro uppercase tracking-wider text-fg-subtle">Latency</dt>
          <dd className="font-mono text-meta font-semibold tabular-nums text-fg">
            {stats.avg_latency_ms > 0 ? `${stats.avg_latency_ms} ms` : "—"}
          </dd>
        </div>
        <div className="px-2">
          <dt className="text-micro uppercase tracking-wider text-fg-subtle">Tokens</dt>
          <dd className="font-mono text-meta font-semibold tabular-nums text-fg">
            {formatCompact(stats.total_tokens)}
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-micro text-fg-subtle">
        <span>
          Success{" "}
          <span className="font-mono tabular-nums text-fg">
            {stats.total_requests > 0 ? `${stats.success_rate.toFixed(1)}%` : "—"}
          </span>
        </span>
        <span>
          TPS{" "}
          <span className="font-mono tabular-nums text-fg">
            {stats.avg_tps > 0 ? stats.avg_tps.toFixed(1) : "—"}
          </span>
        </span>
        <span className="inline-flex items-center gap-1">
          <Clock className="h-3 w-3" />
          <span>{formatTimeAgo(stats.last_request_at)}</span>
        </span>
      </div>

      {isExpanded && (
        <div className="border-t border-line pt-3">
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
      <Tr
        onClick={() => onToggleExpand(model.id)}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onToggleExpand(model.id);
          }
        }}
        tabIndex={0}
        className="group h-11 cursor-pointer"
      >
        <Td className="max-w-[22rem]">
          <div className="flex items-center gap-2">
            <IconButton
              variant="ghost"
              size="sm"
              label="Copy model ID"
              onClick={(event) => {
                event.stopPropagation();
                onCopy(model.id, model.id);
              }}
              className={isCopied ? "text-success-fg" : "text-fg-subtle hover:text-fg"}
              icon={isCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            />
            <div className="min-w-0">
              <code
                className="block truncate font-mono text-micro font-semibold text-fg"
                title={model.id}
              >
                {model.id}
              </code>
              <span className="block truncate text-micro text-fg-subtle">
                {model.name}
                {model.root && model.root !== model.id ? ` · root: ${model.root}` : ""}
              </span>
            </div>
          </div>
        </Td>
        <Td>
          <div className="text-meta text-fg-muted">{model.provider}</div>
          <div className="text-micro text-fg-subtle">{model.type}</div>
        </Td>
        <Td>
          <CapabilityBadges model={model} />
        </Td>
        <Td>
          <div className="font-mono text-meta tabular-nums text-fg-muted">
            {formatContext(model.context_window)}
          </div>
          <div className="text-micro uppercase tracking-wider text-fg-subtle">
            {model.context_source ?? "default"}
          </div>
        </Td>
        <Td>
          <StatusBadge status={model.status} />
        </Td>
        <TdNumeric>{formatCompact(stats.total_requests)}</TdNumeric>
        <TdNumeric>
          {stats.total_requests > 0 ? `${stats.success_rate.toFixed(1)}%` : "—"}
        </TdNumeric>
        <TdNumeric>{stats.avg_latency_ms > 0 ? `${stats.avg_latency_ms} ms` : "—"}</TdNumeric>
        <TdNumeric>{stats.avg_tps > 0 ? stats.avg_tps.toFixed(1) : "—"}</TdNumeric>
        <TdNumeric>{formatCompact(stats.total_tokens)}</TdNumeric>
        <Td className="whitespace-nowrap text-micro text-fg-subtle">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3 w-3" />
            <span>{formatTimeAgo(stats.last_request_at)}</span>
          </span>
        </Td>
        <Td className="text-right">
          <div className="inline-flex items-center gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100">
            <Button
              variant="ghost"
              size="sm"
              onClick={(event) => {
                event.stopPropagation();
                onCopy(model.id, `row-${model.id}`);
              }}
              title="Copy model ID"
            >
              {isRowCopied ? "Copied" : "Copy ID"}
            </Button>
            <IconButton
              variant="ghost"
              size="sm"
              label={isExpanded ? "Hide details" : "Show details"}
              onClick={(event) => {
                event.stopPropagation();
                onToggleExpand(model.id);
              }}
              icon={
                isExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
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
        <TableShell className="[&>table]:min-w-[1080px]">
          <TableHead>
            <Tr className="hover:bg-transparent">
              <Th>Model</Th>
              <Th>Provider</Th>
              <Th>Capabilities</Th>
              <Th>Context</Th>
              <Th>Status</Th>
              <ThNumeric>Req 24h</ThNumeric>
              <ThNumeric>Success</ThNumeric>
              <ThNumeric>Latency</ThNumeric>
              <ThNumeric>TPS</ThNumeric>
              <ThNumeric>Tokens 24h</ThNumeric>
              <Th>Last used</Th>
              <Th className="text-right">Actions</Th>
            </Tr>
          </TableHead>
          <TableBody>
            {filteredModels.length === 0 ? (
              <Tr className="hover:bg-transparent">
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
            <div className="flex justify-center border-t border-line px-4 py-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setVisibleCount((count) => count + SHOW_MORE_STEP)}
              >
                Show more ({filteredModels.length - visibleModels.length} remaining)
              </Button>
            </div>
          )}
          <div className="flex flex-col items-center justify-between gap-1 border-t border-line px-4 py-2.5 text-micro text-fg-subtle sm:flex-row">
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
