import { Activity, KeyRound, Search, ShieldCheck, Shuffle } from "lucide-react";
import type React from "react";
import type { ClientKeyItem } from "../../lib/api";
import { Badge, Card, Field, Input, Select } from "../ui";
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
    <Card className="p-4 space-y-3">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <Field className="lg:col-span-5" label="Filter by Client Key" htmlFor="model-key-filter">
          <div className="relative">
            <KeyRound className="w-3.5 h-3.5 text-fg-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Select
              id="model-key-filter"
              value={selectedKeyId}
              onChange={(e) => onKeyChange(e.target.value)}
              className="bg-surface-2 pl-8 pr-3"
            >
              <option value="">All Models — no key filter</option>
              {keys.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name} — {k.displayKey}
                  {k.isActive ? "" : " (inactive)"}
                  {k.isFollowUpstream ? " · pass-through" : ""}
                </option>
              ))}
            </Select>
          </div>
        </Field>

        <Field className="lg:col-span-4" label="Search Model" htmlFor="model-search">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-fg-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              id="model-search"
              type="text"
              name="model-search"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search id, name, provider..."
              className="bg-surface-2 pl-8 pr-3"
            />
          </div>
        </Field>

        <Field className="lg:col-span-3" label="Provider" htmlFor="model-provider-filter">
          <Select
            id="model-provider-filter"
            value={providerFilter}
            onChange={(e) => onProviderFilterChange(e.target.value)}
            className="bg-surface-2"
          >
            <option value="all">All providers ({providers.length})</option>
            {providers.map((provider) => (
              <option key={provider} value={provider}>
                {provider}
              </option>
            ))}
          </Select>
        </Field>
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
          <Badge>
            {(selectedKey.allowedProviders || []).length} provider
            {(selectedKey.allowedProviders || []).length === 1 ? "" : "s"} enabled
          </Badge>
          {selectedKey.isFollowUpstream && (
            <Badge tone="warning">
              <Shuffle className="w-3 h-3" />
              <span>pass-through</span>
            </Badge>
          )}
          {!selectedKey.isFollowUpstream && (
            <Badge>
              <ShieldCheck className="w-3 h-3" />
              <span>{selectedKey.roundRobinProviders ? "round-robin" : "primary only"}</span>
            </Badge>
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
    </Card>
  );
};
