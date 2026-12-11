import { Activity, KeyRound, Search, ShieldCheck, Shuffle } from "lucide-react";
import type React from "react";
import { Input, Select, Toolbar } from "../../components/ui";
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
    <div className="space-y-2">
      <Toolbar
        left={
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
              <Input
                id="model-search"
                type="text"
                name="model-search"
                aria-label="Search models"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search id, name, provider…"
                className="w-56 max-w-full pl-8"
              />
            </div>

            <Select
              id="model-provider-filter"
              aria-label="Filter by provider"
              value={providerFilter}
              onChange={(e) => onProviderFilterChange(e.target.value)}
              className="w-44 max-w-full"
            >
              <option value="all">All providers ({providers.length})</option>
              {providers.map((provider) => (
                <option key={provider} value={provider}>
                  {provider}
                </option>
              ))}
            </Select>

            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
              <Select
                id="model-key-filter"
                aria-label="Filter by client key"
                value={selectedKeyId}
                onChange={(e) => onKeyChange(e.target.value)}
                className="w-60 max-w-full pl-8"
              >
                <option value="">All models — no key filter</option>
                {keys.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name} — {k.displayKey}
                    {k.isActive ? "" : " (inactive)"}
                    {k.isFollowUpstream ? " · pass-through" : ""}
                  </option>
                ))}
              </Select>
            </div>
          </>
        }
      />

      {selectedKey ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-fg-subtle">
          <span className="inline-flex items-center gap-1.5 text-fg-muted">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                selectedKey.isActive ? "bg-success-solid" : "bg-surface-4"
              }`}
            />
            {selectedKey.name}
          </span>
          <code className="font-mono text-micro text-fg-subtle">{selectedKey.displayKey}</code>
          <span>
            {(selectedKey.allowedProviders || []).length} provider
            {(selectedKey.allowedProviders || []).length === 1 ? "" : "s"} enabled
          </span>
          {selectedKey.isFollowUpstream ? (
            <span className="inline-flex items-center gap-1">
              <Shuffle className="h-3 w-3" />
              pass-through
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3 w-3" />
              {selectedKey.roundRobinProviders ? "round-robin" : "primary only"}
            </span>
          )}
          {selectedKey.tokenLimit ? (
            <span className="font-mono tabular-nums">
              quota {formatCompact(selectedKey.usedTokens)} /{" "}
              {formatCompact(selectedKey.tokenLimit)} tokens
            </span>
          ) : null}
        </div>
      ) : (
        <div className="flex items-center gap-1.5 text-meta text-fg-subtle">
          <Activity className="h-3.5 w-3.5" />
          <span>
            Showing every model available across all active upstream providers (no key scoping).
          </span>
        </div>
      )}
    </div>
  );
};
