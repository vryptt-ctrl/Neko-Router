import { AlertCircle, Cpu, RefreshCw, Search } from "lucide-react";
import type React from "react";
import type { UpstreamKeyItem, UpstreamModelItem } from "../../lib/api";
import { Badge, Button, Card, EmptyState, Input, Toggle } from "../ui";
import { Modal } from "../ui/Modal";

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
    ariaLabel={`Model Routing Catalog: ${upstream.name}`}
    maxWidth="max-w-xl"
    className="flex flex-col overflow-hidden max-h-[88vh] p-6 rounded-lg"
  >
    <div className="flex items-center space-x-3 pb-3 border-b border-line">
      <div className="flex items-center space-x-1.5">
        <Button
          type="button"
          onClick={onClose}
          className="w-3 h-3 rounded-full skeuo-btn-danger transition-colors inline-block cursor-pointer"
          title="Close"
        />
        <span className="w-3 h-3 rounded-full bg-warning-solid inline-block" />
        <span className="w-3 h-3 rounded-full bg-success-solid inline-block" />
      </div>
      <div>
        <h3 className="text-sm font-bold text-fg">Model Routing Catalog: {upstream.name}</h3>
        <p className="text-xs text-fg-subtle mt-0.5">
          Provider: <span className="uppercase font-semibold">{upstream.provider}</span> ·{" "}
          {totalEnabledInModal} of {modelsList.length} models active
        </p>
      </div>
    </div>

    <div className="my-3 p-3 rounded-md bg-warning-bg border border-warning-border text-warning-fg text-xs flex items-start space-x-2.5">
      <AlertCircle className="w-4 h-4 text-warning-fg shrink-0 mt-0.5" />
      <div className="leading-relaxed">
        <span className="font-semibold">Security & Cost Policy:</span> All fetched models are set to{" "}
        <strong>OFF by default</strong>. Explicitly toggle ON only the models you want clients to be
        able to route through this upstream provider.
      </div>
    </div>

    {modelsError && (
      <div className="mb-3 p-2.5 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs">
        {modelsError}
      </div>
    )}

    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 mb-3">
      <div className="relative flex-1">
        <Search className="w-3.5 h-3.5 text-fg-subtle absolute left-3 top-2.5" />
        <Input
          type="text"
          value={modelsSearch}
          onChange={(e) => onModelsSearchChange(e.target.value)}
          placeholder="Filter models (e.g. 4o, sonnet)..."
          className="pl-8"
        />
      </div>

      <div className="flex items-center space-x-2">
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={onFetchModels}
          disabled={fetchingModels}
          className="gap-1.5 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${fetchingModels ? "animate-spin" : ""}`} />
          <span>{fetchingModels ? "Fetching..." : "Fetch Models from Provider"}</span>
        </Button>

        {modelsList.length > 0 && (
          <div className="flex items-center space-x-1">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onToggleAllModels(true)}
              className="px-2 text-[11px]"
              title="Turn ON all models"
            >
              Enable All
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onToggleAllModels(false)}
              className="px-2 text-[11px] text-danger-fg"
              title="Turn OFF all models"
            >
              Disable All
            </Button>
          </div>
        )}
      </div>
    </div>

    <Card className="flex-1 overflow-y-auto min-h-[220px] max-h-[360px] rounded-md p-1 divide-y divide-line-subtle shadow-none">
      {modelsList.length === 0 ? (
        <EmptyState
          icon={<Cpu className="w-8 h-8" />}
          title="No models discovered yet"
          description='Click "Fetch Models from Provider" above to auto-discover all models supported by this upstream.'
        />
      ) : filteredModels.length === 0 ? (
        <EmptyState title={`No models matching "${modelsSearch}"`} className="py-8" />
      ) : (
        filteredModels.map((m) => (
          <div
            key={m.id}
            className="flex items-center justify-between p-2.5 hover:bg-surface-3 rounded-md transition-colors"
          >
            <div className="flex items-center space-x-2.5 min-w-0 pr-2">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${m.enabled ? "bg-success-solid shadow-[0_0_6px_var(--success-border)]" : "bg-surface-4"}`}
              />
              <div className="min-w-0">
                <span className="font-mono text-xs font-semibold text-fg truncate block">
                  {m.id}
                </span>
              </div>
            </div>

            <div className="flex items-center space-x-3 shrink-0">
              <Badge tone={m.enabled ? "success" : "neutral"}>
                {m.enabled ? "ENABLED" : "OFF"}
              </Badge>

              <Toggle
                checked={m.enabled}
                onChange={() => onToggleModel(m.id, m.enabled)}
                disabled={togglingModelId === m.id}
                label={`${m.enabled ? "Disable" : "Enable"} ${m.id}`}
              />
            </div>
          </div>
        ))
      )}
    </Card>

    <div className="mt-4 pt-3 border-t border-line flex items-center justify-between text-xs">
      <span className="text-fg-subtle text-[11px]">
        Showing {filteredModels.length} of {modelsList.length} models
      </span>
      <Button type="button" variant="primary" onClick={onClose}>
        Done
      </Button>
    </div>
  </Modal>
);
