import { AlertCircle, Cpu, RefreshCw, Search } from "lucide-react";
import type React from "react";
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
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-scrim backdrop-blur-xs p-4"
    onClick={onClose}
    onKeyDown={(e) => {
      if (e.key === "Escape") onClose();
    }}
    role="dialog"
    aria-modal="true"
    tabIndex={-1}
  >
    <div
      className="w-full max-w-xl skeuo-modal rounded-lg p-6 flex flex-col max-h-[88vh]"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
      role="document"
    >
      <div className="flex items-center space-x-3 pb-3 border-b border-line">
        <div className="flex items-center space-x-1.5">
          <button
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
          <span className="font-semibold">Security & Cost Policy:</span> All fetched models are set
          to <strong>OFF by default</strong>. Explicitly toggle ON only the models you want clients
          to be able to route through this upstream provider.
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
          <input
            type="text"
            value={modelsSearch}
            onChange={(e) => onModelsSearchChange(e.target.value)}
            placeholder="Filter models (e.g. 4o, sonnet)..."
            className="w-full pl-8 pr-3 py-1.5 rounded-md skeuo-inset text-xs text-fg focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>

        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={onFetchModels}
            disabled={fetchingModels}
            className="skeuo-btn-primary px-3 py-1.5 rounded-md text-xs font-medium flex items-center space-x-1.5 shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${fetchingModels ? "animate-spin" : ""}`} />
            <span>{fetchingModels ? "Fetching..." : "Fetch Models from Provider"}</span>
          </button>

          {modelsList.length > 0 && (
            <div className="flex items-center space-x-1">
              <button
                type="button"
                onClick={() => onToggleAllModels(true)}
                className="skeuo-btn px-2 py-1.5 rounded-md text-[11px] font-medium cursor-pointer"
                title="Turn ON all models"
              >
                Enable All
              </button>
              <button
                type="button"
                onClick={() => onToggleAllModels(false)}
                className="skeuo-btn px-2 py-1.5 rounded-md text-[11px] font-medium text-danger-fg cursor-pointer"
                title="Turn OFF all models"
              >
                Disable All
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto min-h-[220px] max-h-[360px] border border-line rounded-md p-1 divide-y divide-line-subtle">
        {modelsList.length === 0 ? (
          <div className="py-12 text-center text-xs text-fg-muted">
            <Cpu className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="font-semibold text-fg-muted">No models discovered yet</p>
            <p className="mt-1 text-[11px]">
              Click <strong>"Fetch Models from Provider"</strong> above to auto-discover all models
              supported by this upstream.
            </p>
          </div>
        ) : filteredModels.length === 0 ? (
          <div className="py-8 text-center text-xs text-fg-subtle">
            No models matching "{modelsSearch}"
          </div>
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
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded ${m.enabled ? "bg-success-bg text-success-fg border border-success-border" : "bg-surface-3 text-fg-subtle"}`}
                >
                  {m.enabled ? "ENABLED" : "OFF"}
                </span>

                <button
                  type="button"
                  role="switch"
                  aria-checked={m.enabled}
                  disabled={togglingModelId === m.id}
                  onClick={() => onToggleModel(m.id, m.enabled)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-line transition-colors duration-150 ease-in-out focus:outline-none ${m.enabled ? "bg-success-solid shadow-[var(--highlight-top)]" : "bg-surface-3"}`}
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-surface-2 shadow-sm ring-0 transition duration-150 ease-in-out ${m.enabled ? "translate-x-4" : "translate-x-0"}`}
                  />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="mt-4 pt-3 border-t border-line flex items-center justify-between text-xs">
        <span className="text-fg-subtle text-[11px]">
          Showing {filteredModels.length} of {modelsList.length} models
        </span>
        <button
          type="button"
          onClick={onClose}
          className="skeuo-btn-primary px-4 py-1.5 rounded-md font-semibold text-xs cursor-pointer"
        >
          Done
        </button>
      </div>
    </div>
  </div>
);
