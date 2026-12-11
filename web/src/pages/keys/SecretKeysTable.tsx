import {
  AlertTriangle,
  Check,
  Copy,
  Edit3,
  Gauge,
  Key,
  Layers,
  Plus,
  Radio,
  RotateCcw,
  RotateCw,
  Search,
  Shield,
  Sliders,
  Trash2,
  Zap,
} from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import {
  Badge,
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
import type { ClientKeyItem, UpstreamKeyItem } from "../../lib/api";
import { isPassThrough } from "./utils";

interface SecretKeysTableProps {
  secretKeys: ClientKeyItem[];
  selectedSecretIds: Set<string>;
  setSelectedSecretIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  copiedId: string | null;
  copyToClipboard: (text: string, id: string) => void;
  upstreams: UpstreamKeyItem[];
  handleToggleSecretKey: (key: ClientKeyItem) => Promise<void>;
  setActivePermKey: (key: ClientKeyItem | null) => void;
  openEditSecretModal: (key: ClientKeyItem) => void;
  openRotateSecretModal: (key: ClientKeyItem) => void;
  handleResetSecretQuota: (id: string) => Promise<void>;
  handleDeleteSecretKey: (id: string) => Promise<void>;
  openCreateSecretModal: () => void;
  handleDeleteSelectedSecrets: () => Promise<void>;
  deletingSecretBatch: boolean;
}

const CHECKBOX_CLASS =
  "h-3.5 w-3.5 cursor-pointer rounded border-line-input accent-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

export const SecretKeysTable: React.FC<SecretKeysTableProps> = ({
  secretKeys,
  selectedSecretIds,
  setSelectedSecretIds,
  copiedId,
  copyToClipboard,
  upstreams,
  handleToggleSecretKey,
  setActivePermKey,
  openEditSecretModal,
  openRotateSecretModal,
  handleResetSecretQuota,
  handleDeleteSecretKey,
  openCreateSecretModal,
  handleDeleteSelectedSecrets,
  deletingSecretBatch,
}) => {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "disabled">("all");

  const visibleKeys = useMemo(() => {
    const q = query.trim().toLowerCase();
    return secretKeys.filter((k) => {
      if (statusFilter === "active" && !k.isActive) return false;
      if (statusFilter === "disabled" && k.isActive) return false;
      if (!q) return true;
      return [k.name, k.displayKey, k.apiKeyName, k.key].some((value) =>
        value?.toLowerCase().includes(q),
      );
    });
  }, [secretKeys, query, statusFilter]);

  const allVisibleSelected =
    visibleKeys.length > 0 && visibleKeys.every((k) => selectedSecretIds.has(k.id));
  const someVisibleSelected =
    !allVisibleSelected && visibleKeys.some((k) => selectedSecretIds.has(k.id));
  const hasFilters = query.trim().length > 0 || statusFilter !== "all";

  const toggleAllVisible = () => {
    setSelectedSecretIds((prev) => {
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
        <h3 className="text-body-sm font-semibold text-fg">AI Proxy Secret Keys</h3>
        <p className="text-meta text-fg-subtle">
          Client keys for downstream AI tools. Controls provider access (default OFF), quotas, and
          round-robin routing.
        </p>
      </div>

      {/* Bulk Action Bar for Secret Keys */}
      {selectedSecretIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-danger-border bg-surface-2 px-3 py-2">
          <span className="text-meta font-medium text-danger-fg">
            {selectedSecretIds.size} secret key(s) selected
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="danger"
              size="sm"
              onClick={handleDeleteSelectedSecrets}
              disabled={deletingSecretBatch}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete selected ({selectedSecretIds.size})</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setSelectedSecretIds(new Set())}>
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
                    placeholder="Search label, key or owner"
                    aria-label="Search secret keys"
                    className="h-7 pl-8 text-meta"
                  />
                </div>
                <Select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "disabled")}
                  aria-label="Filter secret keys by status"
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
                  aria-label="Select all secret keys"
                  checked={allVisibleSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someVisibleSelected;
                  }}
                  onChange={toggleAllVisible}
                  className={CHECKBOX_CLASS}
                />
              </Th>
              <Th>Label / Name</Th>
              <Th>Secret key</Th>
              <Th>Parent API key</Th>
              <Th>Status</Th>
              <Th>Providers & routing</Th>
              <ThNumeric>Token quota</ThNumeric>
              <ThNumeric>Rate limit</ThNumeric>
              <ThNumeric>Requests</ThNumeric>
              <Th className="text-right">Actions</Th>
            </Tr>
          </TableHead>
          <TableBody>
            {secretKeys.length === 0 ? (
              <Tr className="hover:bg-transparent">
                <Td colSpan={10} className="p-0">
                  <EmptyState
                    icon={<Key className="h-8 w-8" />}
                    title="No secret keys configured yet"
                    description="Generate a secret key to grant AI clients access to Neko-Router's proxy endpoints."
                    action={
                      <Button variant="primary" size="sm" onClick={openCreateSecretModal}>
                        <Plus className="h-3.5 w-3.5" />
                        <span>Generate secret key</span>
                      </Button>
                    }
                  />
                </Td>
              </Tr>
            ) : visibleKeys.length === 0 ? (
              <Tr className="hover:bg-transparent">
                <Td colSpan={10} className="p-0">
                  <EmptyState
                    title="No secret keys match your filters"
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
              visibleKeys.map((k) => {
                const isCopied = copiedId === k.id;
                const hasTokenLimit =
                  k.tokenLimit !== null && k.tokenLimit !== undefined && k.tokenLimit > 0;
                const percentage = hasTokenLimit
                  ? Math.min(100, Math.round(((k.usedTokens || 0) / (k.tokenLimit || 1)) * 100))
                  : 0;
                const isExceeded = hasTokenLimit && (k.usedTokens || 0) >= (k.tokenLimit || 1);
                const quotaBarTone = isExceeded
                  ? "bg-danger-solid"
                  : percentage >= 80
                    ? "bg-warning-solid"
                    : "bg-success-solid";

                const isKeyPassThrough = Boolean(
                  k.isFollowUpstream ||
                    k.key === "bb-default" ||
                    k.key?.startsWith("bb-default") ||
                    (k.allowedProviders || []).some((id) => {
                      const up = upstreams.find((u) => u.id === id);
                      return up
                        ? isPassThrough(up)
                        : id === "up_bandelbanget_follow" || id === "bb";
                    }),
                );

                const relevantUpstreams = isKeyPassThrough
                  ? upstreams.filter(isPassThrough)
                  : upstreams.filter((u) => !isPassThrough(u));

                const allowedCount = (k.allowedProviders || []).filter((id) =>
                  relevantUpstreams.some((u) => u.id === id),
                ).length;
                const isRoundRobin = k.roundRobinProviders !== false;

                return (
                  <Tr key={k.id} className="group">
                    <Td className="pl-4 pr-0">
                      <input
                        type="checkbox"
                        aria-label={`Select secret key ${k.name}`}
                        checked={selectedSecretIds.has(k.id)}
                        onChange={(e) => {
                          e.stopPropagation();
                          setSelectedSecretIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(k.id)) next.delete(k.id);
                            else next.add(k.id);
                            return next;
                          });
                        }}
                        className={CHECKBOX_CLASS}
                      />
                    </Td>

                    <Td className="max-w-48">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium text-fg">{k.name}</span>
                        {k.isFollowUpstream && (
                          <Badge tone="brand" className="shrink-0">
                            Follow upstream
                          </Badge>
                        )}
                      </div>
                    </Td>

                    <Td>
                      {isKeyPassThrough ||
                      k.key === "bb-default" ||
                      k.key?.startsWith("bb-default") ? (
                        <Badge tone="brand" className="gap-1.5">
                          <Radio className="h-3 w-3 text-brand-300" />
                          <span>Pass-through</span>
                        </Badge>
                      ) : (
                        <div className="flex min-w-0 items-center gap-1">
                          <span className="truncate font-mono text-micro text-fg-muted">
                            {k.displayKey}
                          </span>
                          <IconButton
                            label="Copy secret key"
                            icon={
                              isCopied ? (
                                <Check className="h-3.5 w-3.5 text-success-fg" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )
                            }
                            variant="ghost"
                            size="sm"
                            onClick={() => copyToClipboard(k.key, k.id)}
                            className="shrink-0 text-fg-subtle hover:text-fg"
                          />
                        </div>
                      )}
                    </Td>

                    <Td>
                      <span className="inline-flex max-w-40 items-center gap-1 text-meta text-fg-muted">
                        <Shield className="h-3 w-3 shrink-0 text-fg-subtle" />
                        <span className="truncate">{k.apiKeyName || "Unassigned"}</span>
                      </span>
                    </Td>

                    <Td>
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            k.isActive ? "bg-success-solid" : "bg-fg-disabled"
                          }`}
                        />
                        <span className="text-micro text-fg-muted">
                          {k.isActive ? "Active" : "Disabled"}
                        </span>
                        <Toggle
                          checked={Boolean(k.isActive)}
                          onChange={() => handleToggleSecretKey(k)}
                          label={k.isActive ? "Disable secret key" : "Enable secret key"}
                        />
                      </div>
                    </Td>

                    <Td>
                      <button
                        type="button"
                        onClick={() => setActivePermKey(k)}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-control border border-line bg-surface-2 px-2 py-1 text-micro text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
                        title="Configure permitted upstream providers and round-robin for this secret key"
                      >
                        <Layers className="h-3.5 w-3.5 shrink-0 text-brand-400" />
                        <span
                          className={`truncate font-medium ${
                            isKeyPassThrough
                              ? "text-brand-300"
                              : allowedCount > 0
                                ? "text-success-fg"
                                : "text-warning-fg"
                          }`}
                        >
                          {allowedCount} of {relevantUpstreams.length} allowed
                        </span>
                        {isRoundRobin ? (
                          <Badge tone="brand" className="shrink-0 gap-0.5 px-1">
                            <RotateCw className="h-2.5 w-2.5" />
                            <span>RR</span>
                          </Badge>
                        ) : (
                          <Badge tone="neutral" className="shrink-0 px-1">
                            Primary
                          </Badge>
                        )}
                      </button>
                    </Td>

                    <TdNumeric className="min-w-40">
                      <button
                        type="button"
                        onClick={() => openEditSecretModal(k)}
                        title="Edit token quota"
                        className="group/quota w-full space-y-1 text-right transition-colors"
                      >
                        {hasTokenLimit ? (
                          <>
                            <div className="flex items-baseline justify-between gap-2 font-mono text-micro tabular-nums">
                              <span className="font-semibold text-fg">
                                {(k.usedTokens || 0).toLocaleString()}
                              </span>
                              <span className="text-fg-subtle">
                                / {k.tokenLimit?.toLocaleString()}
                              </span>
                            </div>
                            <div className="h-1 w-full overflow-hidden rounded-full bg-surface-3">
                              <div
                                className={`h-full rounded-full transition-all ${quotaBarTone}`}
                                style={{ width: `${percentage}%` }}
                              />
                            </div>
                            {isExceeded && (
                              <span className="inline-flex items-center gap-1 text-micro font-medium text-danger-fg">
                                <AlertTriangle className="h-3 w-3" />
                                Quota exceeded
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="inline-flex items-center justify-end gap-1 text-micro text-fg-subtle transition-colors group-hover/quota:text-fg-muted">
                            <Zap className="h-3 w-3" />
                            Unlimited
                          </span>
                        )}
                      </button>
                    </TdNumeric>

                    <TdNumeric>
                      <button
                        type="button"
                        onClick={() => openEditSecretModal(k)}
                        title="Edit rate limit"
                        className="inline-flex items-center justify-end gap-1 text-micro text-fg-muted transition-colors hover:text-fg"
                      >
                        {k.rateLimit ? (
                          <>
                            <Gauge className="h-3 w-3 text-fg-subtle" />
                            <span>{k.rateLimit} req/m</span>
                          </>
                        ) : (
                          <span className="text-fg-subtle">Unlimited</span>
                        )}
                      </button>
                    </TdNumeric>

                    <TdNumeric className="font-semibold text-fg">
                      {k.totalRequests.toLocaleString()}
                    </TdNumeric>

                    <Td className="text-right">
                      <div className="flex items-center justify-end gap-1 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                        <IconButton
                          label="Manage allowed providers & routing for this key"
                          icon={<Sliders className="h-3.5 w-3.5" />}
                          variant="ghost"
                          size="sm"
                          onClick={() => setActivePermKey(k)}
                          className="text-fg-muted hover:text-brand-300"
                        />
                        <IconButton
                          label="Edit key limits, quotas & name"
                          icon={<Edit3 className="h-3.5 w-3.5" />}
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditSecretModal(k)}
                          className="text-fg-muted hover:text-brand-300"
                        />
                        <IconButton
                          label="Rotate / regenerate secret key string (sk-neko-...)"
                          icon={<RotateCw className="h-3.5 w-3.5" />}
                          variant="ghost"
                          size="sm"
                          onClick={() => openRotateSecretModal(k)}
                          className="text-fg-muted hover:text-warning-fg"
                        />
                        {hasTokenLimit && (
                          <IconButton
                            label="Reset used token quota back to 0"
                            icon={<RotateCcw className="h-3.5 w-3.5" />}
                            variant="ghost"
                            size="sm"
                            onClick={() => handleResetSecretQuota(k.id)}
                            className="text-fg-muted hover:text-brand-300"
                          />
                        )}
                        <IconButton
                          label="Delete secret key"
                          icon={<Trash2 className="h-3.5 w-3.5" />}
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDeleteSecretKey(k.id)}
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
