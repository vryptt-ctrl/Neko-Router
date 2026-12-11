import { AlertCircle, Cpu, RefreshCw, Search } from "lucide-react";
import type React from "react";
import { Button, EmptyState, Input, SkeletonRows } from "../../components/ui";
import { Modal } from "../../components/ui/Modal";
import type { UpstreamKeyItem, UpstreamModelItem } from "../../lib/api";

interface ModelsModalProps {
  upstream: UpstreamKeyItem;
  modelsList: UpstreamModelItem[];
  filteredModels: UpstreamModelItem[];
  totalEnabledInModal: number;
  modelsSearch: string;
  onModelsSearchChange: (value: string) => void;
  modelsError: string;
  fetchingModels: boolean;
  togglingModelId: string | null;
  onFetchModels: () => Promise<void> | void;
  onToggleAllModels: (enableAll: boolean) => Promise<void> | void;
  onToggleModel: (modelId: string, currentEnabled: boolean) => Promise<void> | void;
  onClose: () => void;
}

export const ModelsModal: React.FC<ModelsModalProps> = ({
  upstream,
  modelsList,
  filteredModels,
  totalEnabledInModal,
  modelsSearch,
  onModelsSearchChange,
  modelsError,
  fetchingModels,
  togglingModelId,
  onFetchModels,
  onToggleAllModels,
  onToggleModel,
  onClose,
}) => (
  <Modal
    open={true}
    onClose={onClose}
    title="Model Routing Catalog"
    maxWidth="max-w-xl"
    className="flex max-h-[88vh] flex-col overflow-hidden"
  >
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-micro text-fg-subtle">
      <span className="truncate font-medium text-fg-muted">{upstream.name}</span>
      <span aria-hidden="true">•</span>
      <span className="uppercase tracking-wider">{upstream.provider}</span>
      <span aria-hidden="true">•</span>
      <span className="font-mono tabular-nums">
        {totalEnabledInModal} of {modelsList.length} models active
      </span>
    </div>

    <div className="mt-3 flex items-start gap-2.5 rounded-card border border-line bg-surface-2 px-3 py-2.5 text-meta text-fg-muted">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning-fg" />
      <div className="leading-relaxed">
        <span className="font-semibold text-fg">Security & cost policy:</span> All fetched models
        are <strong>off by default</strong>. Explicitly enable only the models you want clients to
        route through this upstream provider.
      </div>
    </div>

    {modelsError && (
      <div className="mt-3 rounded-control border border-danger-border bg-danger-bg px-2.5 py-2 text-micro text-danger-fg">
        {modelsError}
      </div>
    )}

    <div className="mt-3 flex flex-col items-stretch justify-between gap-2 sm:flex-row sm:items-center">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-fg-subtle" />
        <Input
          type="search"
          value={modelsSearch}
          onChange={(e) => onModelsSearchChange(e.target.value)}
          placeholder="Filter models (e.g. 4o, sonnet)..."
          aria-label="Filter models"
          className="pl-8"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={onFetchModels}
          disabled={fetchingModels}
          className="shrink-0 gap-1.5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${fetchingModels ? "animate-spin" : ""}`} />
          <span>{fetchingModels ? "Fetching..." : "Fetch models from provider"}</span>
        </Button>

        {modelsList.length > 0 && (
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onToggleAllModels(true)}
              title="Turn on all models"
            >
              Enable all
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onToggleAllModels(false)}
              title="Turn off all models"
              className="text-danger-fg"
            >
              Disable all
            </Button>
          </div>
        )}
      </div>
    </div>

    <div className="mt-3 min-h-[220px] flex-1 divide-y divide-line-subtle overflow-y-auto rounded-card border border-line">
      {modelsList.length === 0 ? (
        fetchingModels ? (
          <div className="p-3">
            <SkeletonRows rows={4} />
          </div>
        ) : (
          <EmptyState
            icon={<Cpu className="h-7 w-7" />}
            title="No models discovered yet"
            description='Use "Fetch models from provider" above to auto-discover the models supported by this upstream.'
          />
        )
      ) : filteredModels.length === 0 ? (
        <EmptyState title={`No models matching "${modelsSearch}"`} className="py-8" />
      ) : (
        filteredModels.map((m) => (
          <div
            key={m.id}
            className="flex items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-surface-2"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${m.enabled ? "bg-success-solid" : "bg-fg-disabled"}`}
              />
              <span className="truncate font-mono text-micro font-medium text-fg">{m.id}</span>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <span className="w-6 text-right text-micro text-fg-subtle">
                {m.enabled ? "On" : "Off"}
              </span>
              <input
                type="checkbox"
                checked={m.enabled}
                disabled={togglingModelId === m.id}
                onChange={() => onToggleModel(m.id, m.enabled)}
                aria-label={`${m.enabled ? "Disable" : "Enable"} ${m.id}`}
                className="h-4 w-4 cursor-pointer rounded border-line accent-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
              />
            </div>
          </div>
        ))
      )}
    </div>

    <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3 text-micro">
      <span className="font-mono tabular-nums text-fg-subtle">
        Showing {filteredModels.length} of {modelsList.length} models · {totalEnabledInModal} active
      </span>
      <Button type="button" variant="primary" onClick={onClose}>
        Done
      </Button>
    </div>
  </Modal>
);
