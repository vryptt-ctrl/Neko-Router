import { Activity, KeyRound, Search, ShieldCheck, Shuffle } from "lucide-react";
import type React from "react";
import type { ClientKeyItem } from "../../lib/api";
import { formatCompact } from "./format";

interface ModelsFiltersProps {
  keys: ClientKeyItem[];
  selectedKeyId: string;
  onKeyChange: (id: string) => void;
  selectedKey: ClientKeyItem | null;
  search: string;
  onSearchChange: (value: string) => void;
  providerFilter: string;
  onProviderFilterChange: (value: string) => void;
  providers: string[];
}

export const ModelsFilters: React.FC<ModelsFiltersProps> = ({
  keys,
  selectedKeyId,
  onKeyChange,
  selectedKey,
  search,
  onSearchChange,
  providerFilter,
  onProviderFilterChange,
  providers,
}) => {
  return (
    <div className="skeuo-card p-4 space-y-3">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-5">
          <label
            htmlFor="model-key-filter"
            className="block text-[10px] font-bold tracking-wider uppercase text-fg-muted mb-1.5"
          >
            Filter by Client Key
          </label>
          <div className="relative">
            <KeyRound className="w-3.5 h-3.5 text-fg-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              id="model-key-filter"
              value={selectedKeyId}
              onChange={(e) => onKeyChange(e.target.value)}
              className="w-full pl-8 pr-3 py-2 text-xs rounded-md border border-line bg-surface-2 text-fg focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer"
            >
              <option value="">All Models — no key filter</option>
              {keys.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name} — {k.displayKey}
                  {k.isActive ? "" : " (inactive)"}
                  {k.isFollowUpstream ? " · pass-through" : ""}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="lg:col-span-4">
          <label
            htmlFor="model-search"
            className="block text-[10px] font-bold tracking-wider uppercase text-fg-muted mb-1.5"
          >
            Search Model
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-fg-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="model-search"
              type="text"
              name="model-search"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search id, name, provider..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-md border border-line bg-surface-2 text-fg placeholder:text-fg-subtle focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>

        <div className="lg:col-span-3">
          <label
            htmlFor="model-provider-filter"
            className="block text-[10px] font-bold tracking-wider uppercase text-fg-muted mb-1.5"
          >
            Provider
          </label>
          <select
            id="model-provider-filter"
            value={providerFilter}
            onChange={(e) => onProviderFilterChange(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-md border border-line bg-surface-2 text-fg focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer"
          >
            <option value="all">All providers ({providers.length})</option>
            {providers.map((provider) => (
              <option key={provider} value={provider}>
                {provider}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Selected key summary */}
      {selectedKey ? (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line text-[11px]">
          <span className="inline-flex items-center space-x-1.5 font-semibold text-fg">
            <span
              className={`w-1.5 h-1.5 rounded-full ${selectedKey.isActive ? "bg-success-solid" : "bg-surface-4"}`}
            />
            <span>{selectedKey.name}</span>
          </span>
          <code className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-3 text-fg-muted">
            {selectedKey.displayKey}
          </code>
          <span className="px-1.5 py-0.5 rounded border border-line text-fg-subtle">
            {(selectedKey.allowedProviders || []).length} provider
            {(selectedKey.allowedProviders || []).length === 1 ? "" : "s"} enabled
          </span>
          {selectedKey.isFollowUpstream && (
            <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded border border-warning-border bg-warning-bg text-warning-fg">
              <Shuffle className="w-3 h-3" />
              <span>pass-through</span>
            </span>
          )}
          {!selectedKey.isFollowUpstream && (
            <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded border border-line text-fg-subtle">
              <ShieldCheck className="w-3 h-3" />
              <span>{selectedKey.roundRobinProviders ? "round-robin" : "primary only"}</span>
            </span>
          )}
          {selectedKey.tokenLimit ? (
            <span className="text-fg-subtle">
              quota {formatCompact(selectedKey.usedTokens)} /{" "}
              {formatCompact(selectedKey.tokenLimit)} tokens
            </span>
          ) : null}
        </div>
      ) : (
        <div className="flex items-center space-x-1.5 pt-2 border-t border-line text-[11px] text-fg-subtle">
          <Activity className="w-3.5 h-3.5" />
          <span>
            Showing every model available across all active upstream providers (no key scoping).
          </span>
        </div>
      )}
    </div>
  );
};
