import { Check, Copy, Edit3, Key, Plus, RotateCw, Search, Terminal, Trash2 } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  Input,
  Select,
  TableBody,
  TableHead,
  TableShell,
  Td,
  TdNumeric,
  Th,
  ThNumeric,
  Toggle,
  Toolbar,
  Tr,
} from "../../components/ui";
import type { ApiKeyItem } from "../../lib/api";

interface RouterKeysTableProps {
  routerApiKeys: ApiKeyItem[];
  selectedRouterKeyIds: Set<string>;
  setSelectedRouterKeyIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  copiedId: string | null;
  copyToClipboard: (text: string, id: string) => void;
  handleToggleApiKey: (apiKey: ApiKeyItem) => Promise<void>;
  openEditApiKeyModal: (apiKey: ApiKeyItem) => void;
  openRotateApiKeyModal: (apiKey: ApiKeyItem) => void;
  handleDeleteApiKey: (id: string, name: string) => Promise<void>;
  openCreateApiKeyModal: () => void;
  handleDeleteSelectedRouterKeys: () => Promise<void>;
  deletingRouterBatch: boolean;
}

const CHECKBOX_CLASS =
  "h-3.5 w-3.5 cursor-pointer rounded border-line-input accent-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

export const RouterKeysTable: React.FC<RouterKeysTableProps> = ({
  routerApiKeys,
  selectedRouterKeyIds,
  setSelectedRouterKeyIds,
  copiedId,
  copyToClipboard,
  handleToggleApiKey,
  openEditApiKeyModal,
  openRotateApiKeyModal,
  handleDeleteApiKey,
  openCreateApiKeyModal,
  handleDeleteSelectedRouterKeys,
  deletingRouterBatch,
}) => {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "disabled">("all");

  const visibleKeys = useMemo(() => {
    const q = query.trim().toLowerCase();
    return routerApiKeys.filter((ak) => {
      if (statusFilter === "active" && !ak.isActive) return false;
      if (statusFilter === "disabled" && ak.isActive) return false;
      if (!q) return true;
      return [ak.name, ak.displayKey, ak.description, ak.key].some((value) =>
        value?.toLowerCase().includes(q),
      );
    });
  }, [routerApiKeys, query, statusFilter]);

  const allVisibleSelected =
    visibleKeys.length > 0 && visibleKeys.every((k) => selectedRouterKeyIds.has(k.id));
  const someVisibleSelected =
    !allVisibleSelected && visibleKeys.some((k) => selectedRouterKeyIds.has(k.id));
  const hasFilters = query.trim().length > 0 || statusFilter !== "all";

  const toggleAllVisible = () => {
    setSelectedRouterKeyIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const k of visibleKeys) next.delete(k.id);
      } else {
        for (const k of visibleKeys) next.add(k.id);
      }
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-body-sm font-semibold text-fg">Router Integration API Keys</h3>
        <p className="text-meta text-fg-subtle">
          Master keys used for programmatic management, router automation, and owning secret keys.
        </p>
      </div>

      {/* Bulk Action Bar for Router API Keys */}
      {selectedRouterKeyIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-danger-border bg-surface-2 px-3 py-2">
          <span className="text-meta font-medium text-danger-fg">
            {selectedRouterKeyIds.size} router API key(s) selected
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="danger"
              size="sm"
              onClick={handleDeleteSelectedRouterKeys}
              disabled={deletingRouterBatch}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete selected ({selectedRouterKeyIds.size})</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSelectedRouterKeyIds(new Set())}
            >
              Deselect all
            </Button>
          </div>
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="border-b border-line p-3">
          <Toolbar
            left={
              <>
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search name, key or description"
                    aria-label="Search router API keys"
                    className="h-7 pl-8 text-meta"
                  />
                </div>
                <Select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "disabled")}
                  aria-label="Filter router API keys by status"
                  className="h-7 w-auto text-meta"
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="disabled">Disabled</option>
                </Select>
              </>
            }
            right={
              hasFilters ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              ) : null
            }
          />
        </div>

        <TableShell>
          <TableHead>
            <Tr className="hover:bg-transparent">
              <Th className="w-10 pl-4 pr-0">
                <input
                  type="checkbox"
                  aria-label="Select all router API keys"
                  checked={allVisibleSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someVisibleSelected;
                  }}
                  onChange={toggleAllVisible}
                  className={CHECKBOX_CLASS}
                />
              </Th>
              <Th>Key name</Th>
              <Th>Integration API key</Th>
              <Th>Description</Th>
              <ThNumeric>Owned secret keys</ThNumeric>
              <Th>Status</Th>
              <Th>Created</Th>
              <Th>Last used</Th>
              <Th className="text-right">Actions</Th>
            </Tr>
          </TableHead>
          <TableBody>
            {routerApiKeys.length === 0 ? (
              <Tr className="hover:bg-transparent">
                <Td colSpan={9} className="p-0">
                  <EmptyState
                    icon={<Terminal className="h-8 w-8" />}
                    title="No router integration API keys found"
                    description="Create an API key to integrate external services or manage downstream secret keys."
                    action={
                      <Button variant="primary" size="sm" onClick={openCreateApiKeyModal}>
                        <Plus className="h-3.5 w-3.5" />
                        <span>Create router key</span>
                      </Button>
                    }
                  />
                </Td>
              </Tr>
            ) : visibleKeys.length === 0 ? (
              <Tr className="hover:bg-transparent">
                <Td colSpan={9} className="p-0">
                  <EmptyState
                    title="No router API keys match your filters"
                    description="Try a different search term or status."
                    action={
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setQuery("");
                          setStatusFilter("all");
                        }}
                      >
                        Clear filters
                      </Button>
                    }
                  />
                </Td>
              </Tr>
            ) : (
              visibleKeys.map((ak) => {
                const isCopied = copiedId === ak.id;
                return (
                  <Tr key={ak.id} className="group">
                    <Td className="pl-4 pr-0">
                      <input
                        type="checkbox"
                        aria-label={`Select router API key ${ak.name}`}
                        checked={selectedRouterKeyIds.has(ak.id)}
                        onChange={(e) => {
                          e.stopPropagation();
                          setSelectedRouterKeyIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(ak.id)) next.delete(ak.id);
                            else next.add(ak.id);
                            return next;
                          });
                        }}
                        className={CHECKBOX_CLASS}
                      />
                    </Td>

                    <Td className="max-w-48">
                      <span className="truncate font-medium text-fg">{ak.name}</span>
                    </Td>

                    <Td>
                      <div className="flex min-w-0 items-center gap-1">
                        <span className="truncate font-mono text-micro text-fg-muted">
                          {ak.displayKey}
                        </span>
                        <IconButton
                          label="Copy API key"
                          icon={
                            isCopied ? (
                              <Check className="h-3.5 w-3.5 text-success-fg" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )
                          }
                          variant="ghost"
                          size="sm"
                          onClick={() => copyToClipboard(ak.key, ak.id)}
                          className="shrink-0 text-fg-subtle hover:text-fg"
                        />
                      </div>
                    </Td>

                    <Td className="max-w-xs truncate text-meta text-fg-subtle">
                      {ak.description || "—"}
                    </Td>

                    <TdNumeric className="text-fg">
                      <span className="inline-flex items-center gap-1">
                        <Key className="h-3 w-3 text-fg-subtle" />
                        {ak.secretKeysCount}
                      </span>
                    </TdNumeric>

                    <Td>
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            ak.isActive ? "bg-success-solid" : "bg-fg-disabled"
                          }`}
                        />
                        <span className="text-micro text-fg-muted">
                          {ak.isActive ? "Active" : "Disabled"}
                        </span>
                        <Toggle
                          checked={Boolean(ak.isActive)}
                          onChange={() => handleToggleApiKey(ak)}
                          label={ak.isActive ? "Disable API key" : "Enable API key"}
                        />
                      </div>
                    </Td>

                    <Td className="whitespace-nowrap text-meta tabular-nums text-fg-subtle">
                      {new Date(ak.createdAt).toLocaleDateString()}
                    </Td>

                    <Td className="whitespace-nowrap text-meta tabular-nums text-fg-subtle">
                      {ak.lastUsedAt ? new Date(ak.lastUsedAt).toLocaleDateString() : "Never"}
                    </Td>

                    <Td className="text-right">
                      <div className="flex items-center justify-end gap-1 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                        <IconButton
                          label="Edit router API key details"
                          icon={<Edit3 className="h-3.5 w-3.5" />}
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditApiKeyModal(ak)}
                          className="text-fg-muted hover:text-brand-300"
                        />
                        <IconButton
                          label="Rotate / regenerate router API key string (nr-api-...)"
                          icon={<RotateCw className="h-3.5 w-3.5" />}
                          variant="ghost"
                          size="sm"
                          onClick={() => openRotateApiKeyModal(ak)}
                          className="text-fg-muted hover:text-warning-fg"
                        />
                        <IconButton
                          label="Delete API key"
                          icon={<Trash2 className="h-3.5 w-3.5" />}
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDeleteApiKey(ak.id, ak.name)}
                          className="text-fg-muted hover:text-danger-fg"
                        />
                      </div>
                    </Td>
                  </Tr>
                );
              })
            )}
          </TableBody>
        </TableShell>
      </Card>
    </div>
  );
};
