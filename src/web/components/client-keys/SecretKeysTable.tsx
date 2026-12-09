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
  Shield,
  Sliders,
  Trash2,
  Zap,
} from "lucide-react";
import type React from "react";
import type { ClientKeyItem, UpstreamKeyItem } from "../../lib/api";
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
  Toggle,
  Tr,
} from "../ui";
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
}) => (
  <div className="space-y-4">
    <div className="flex items-center justify-between">
      <div>
        <h3 className="text-sm font-bold text-fg">AI Proxy Secret Keys</h3>
        <p className="text-[11px] text-fg-subtle">
          Client keys for downstream AI tools. Controls provider access (default OFF), quotas, and
          round-robin routing.
        </p>
      </div>
      <Button
        variant="primary"
        onClick={openCreateSecretModal}
        className="h-auto gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold"
      >
        <Plus className="w-4 h-4" />
        <span>Generate Secret Key</span>
      </Button>
    </div>

    {/* Bulk Action Bar for Secret Keys */}
    {selectedSecretIds.size > 0 && (
      <div className="flex items-center justify-between p-2.5 rounded-xl bg-danger-bg border border-danger-border text-xs">
        <span className="font-bold text-danger-fg">
          {selectedSecretIds.size} secret key(s) selected
        </span>
        <div className="flex items-center space-x-2">
          <Button
            variant="danger"
            onClick={handleDeleteSelectedSecrets}
            disabled={deletingSecretBatch}
            className="h-auto gap-1.5 rounded-lg px-3 py-1 font-bold text-fg shadow-xs"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Selected ({selectedSecretIds.size})</span>
          </Button>
          <Button
            variant="secondary"
            onClick={() => setSelectedSecretIds(new Set())}
            className="h-auto rounded-lg px-2.5 py-1 text-xs font-medium"
          >
            Deselect All
          </Button>
        </div>
      </div>
    )}

    <Card className="overflow-hidden">
      <TableShell>
        <TableHead>
          <Tr className="hover:bg-transparent">
            <Th className="w-10 pl-4 pr-1 py-3">
              <input
                type="checkbox"
                checked={secretKeys.length > 0 && selectedSecretIds.size === secretKeys.length}
                ref={(el) => {
                  if (el)
                    el.indeterminate =
                      selectedSecretIds.size > 0 && selectedSecretIds.size < secretKeys.length;
                }}
                onChange={(e) => {
                  if (e.target.checked) setSelectedSecretIds(new Set(secretKeys.map((k) => k.id)));
                  else setSelectedSecretIds(new Set());
                }}
                className="rounded border-line text-brand-400 focus:ring-ring cursor-pointer"
              />
            </Th>
            <Th className="px-5 py-3">Label / Name</Th>
            <Th className="px-5 py-3">Secret Key</Th>
            <Th className="px-5 py-3">Parent API Key</Th>
            <Th className="px-5 py-3">Status</Th>
            <Th className="px-5 py-3">Permitted Providers & Routing</Th>
            <Th className="px-5 py-3">Token Quota</Th>
            <Th className="px-5 py-3">Rate Limit</Th>
            <Th className="px-5 py-3">Requests</Th>
            <Th className="px-5 py-3 text-right">Actions</Th>
          </Tr>
        </TableHead>
        <TableBody>
          {secretKeys.length === 0 ? (
            <Tr className="hover:bg-transparent">
              <Td colSpan={10} className="p-0 text-center text-fg-subtle">
                <EmptyState
                  className="px-5 py-12"
                  icon={<Key className="w-8 h-8" />}
                  title="No secret keys configured yet"
                  description="Generate a secret key to grant AI clients access to Neko-Router's proxy endpoints."
                />
              </Td>
            </Tr>
          ) : (
            secretKeys.map((k) => {
              const isCopied = copiedId === k.id;
              const hasTokenLimit =
                k.tokenLimit !== null && k.tokenLimit !== undefined && k.tokenLimit > 0;
              const percentage = hasTokenLimit
                ? Math.min(100, Math.round(((k.usedTokens || 0) / (k.tokenLimit || 1)) * 100))
                : 0;
              const isExceeded = hasTokenLimit && (k.usedTokens || 0) >= (k.tokenLimit || 1);

              const isKeyPassThrough = Boolean(
                k.isFollowUpstream ||
                  k.key === "bb-default" ||
                  k.key?.startsWith("bb-default") ||
                  (k.allowedProviders || []).some((id) => {
                    const up = upstreams.find((u) => u.id === id);
                    return up ? isPassThrough(up) : id === "up_bandelbanget_follow" || id === "bb";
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
                <Tr key={k.id}>
                  <Td className="pl-4 pr-1 py-3.5">
                    <input
                      type="checkbox"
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
                      className="rounded border-line text-brand-400 focus:ring-ring cursor-pointer"
                    />
                  </Td>
                  <Td className="px-5 py-3.5 font-semibold text-fg">
                    <div className="flex items-center space-x-2">
                      <span>{k.name}</span>
                      {k.isFollowUpstream && (
                        <Badge tone="success" className="gap-1 px-1.5 py-0.2 font-bold">
                          <span>Follow Upstream</span>
                        </Badge>
                      )}
                    </div>
                  </Td>
                  <Td className="px-5 py-3.5 font-mono text-fg-subtle">
                    {isKeyPassThrough ||
                    k.key === "bb-default" ||
                    k.key?.startsWith("bb-default") ? (
                      <Badge tone="brand" className="gap-1.5 px-2.5 py-1 text-[11px] font-bold">
                        <Radio className="w-3 h-3 text-brand-300 animate-pulse" />
                        <span>Pass-Through</span>
                      </Badge>
                    ) : (
                      <div className="flex items-center space-x-2">
                        <span className="skeuo-card-subtle px-2 py-0.5 rounded text-[11px]">
                          {k.displayKey}
                        </span>
                        <IconButton
                          label="Copy secret key"
                          icon={
                            isCopied ? (
                              <Check className="w-3.5 h-3.5 text-success-fg" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )
                          }
                          variant="ghost"
                          size="sm"
                          onClick={() => copyToClipboard(k.key, k.id)}
                          className="h-auto w-auto p-1 text-fg-subtle hover:text-fg"
                        />
                      </div>
                    )}
                  </Td>

                  {/* Parent API Key Badge */}
                  <Td className="px-5 py-3.5">
                    <Badge
                      tone="success"
                      className="gap-1 px-2 py-0.5 font-mono text-[11px] font-medium"
                    >
                      <Shield className="w-3 h-3 text-success-fg" />
                      <span>{k.apiKeyName || "Unassigned"}</span>
                    </Badge>
                  </Td>

                  <Td className="px-5 py-3.5">
                    <div className="flex items-center gap-1.5">
                      <Toggle
                        checked={Boolean(k.isActive)}
                        onChange={() => handleToggleSecretKey(k)}
                        label={k.isActive ? "Disable secret key" : "Enable secret key"}
                      />
                      <span
                        className={`text-[11px] font-medium ${
                          k.isActive ? "text-success-fg" : "text-fg-subtle"
                        }`}
                      >
                        {k.isActive ? "Active" : "Disabled"}
                      </span>
                    </div>
                  </Td>

                  {/* Permitted Providers & Round Robin */}
                  <Td className="px-5 py-3.5">
                    <button
                      type="button"
                      onClick={() => setActivePermKey(k)}
                      className="skeuo-card-subtle px-2.5 py-1 rounded inline-flex items-center space-x-2 text-[11px] hover:border-brand-500 transition-colors cursor-pointer"
                      title="Configure permitted upstream providers and round-robin for this secret key"
                    >
                      <Layers className="w-3.5 h-3.5 text-brand-400" />
                      {isKeyPassThrough ? (
                        <span className="font-semibold text-brand-300">
                          {allowedCount} of {relevantUpstreams.length} Allowed
                        </span>
                      ) : allowedCount > 0 ? (
                        <span className="font-semibold text-success-fg">
                          {allowedCount} of {relevantUpstreams.length} Allowed
                        </span>
                      ) : (
                        <span className="font-semibold text-warning-fg">0 Allowed (Blocked)</span>
                      )}

                      {isRoundRobin ? (
                        <span title="Round-robin enabled across allowed providers that support the same model">
                          <Badge
                            tone="brand"
                            className="gap-0.5 px-1.5 py-0.2 text-[9px] font-bold"
                          >
                            <RotateCw className="w-2.5 h-2.5 inline mr-0.5" />
                            <span>RR</span>
                          </Badge>
                        </span>
                      ) : (
                        <span title="Primary provider only">
                          <Badge tone="neutral" className="px-1.5 py-0.2 text-[9px] font-medium">
                            Primary
                          </Badge>
                        </span>
                      )}
                    </button>
                  </Td>

                  <Td
                    className="px-5 py-3.5 min-w-40 cursor-pointer hover:bg-surface-3 rounded transition-colors group"
                    title="Click to edit token quota"
                  >
                    <Button
                      variant="ghost"
                      onClick={() => openEditSecretModal(k)}
                      className="h-auto w-full justify-start gap-0 p-0 text-left font-normal hover:bg-transparent"
                    >
                      {hasTokenLimit ? (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-fg font-mono">
                              {(k.usedTokens || 0).toLocaleString()}
                            </span>
                            <span className="text-fg-subtle group-hover:text-brand-400 transition-colors">
                              / {k.tokenLimit?.toLocaleString()}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-sm bg-surface-3 overflow-hidden">
                            <div
                              className={`h-full rounded-sm transition-all ${isExceeded ? "bg-danger-solid" : percentage > 80 ? "bg-warning-solid" : "bg-brand"}`}
                              style={{ width: `${percentage}%` }}
                            />
                          </div>
                          {isExceeded && (
                            <span className="inline-flex items-center text-[10px] font-bold text-danger-fg">
                              <AlertTriangle className="w-3 h-3 mr-1" />
                              Quota Exceeded
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center text-[11px] text-fg-subtle group-hover:text-brand-400 transition-colors">
                          <Zap className="w-3 h-3 mr-1 text-fg-subtle" />
                          Unlimited
                        </span>
                      )}
                    </Button>
                  </Td>

                  <Td
                    className="px-5 py-3.5 text-[11px] cursor-pointer hover:bg-surface-3 rounded transition-colors group"
                    title="Click to edit rate limit"
                  >
                    <Button
                      variant="ghost"
                      onClick={() => openEditSecretModal(k)}
                      className="h-auto w-full justify-start gap-0 p-0 text-left font-normal hover:bg-transparent"
                    >
                      {k.rateLimit ? (
                        <Badge
                          tone="neutral"
                          className="gap-0 px-2 py-0.5 font-medium group-hover:border group-hover:border-brand-500"
                        >
                          <Gauge className="w-3 h-3 mr-1 text-fg-subtle" />
                          {k.rateLimit} req/m
                        </Badge>
                      ) : (
                        <span className="text-fg-subtle group-hover:text-brand-400 transition-colors">
                          Unlimited
                        </span>
                      )}
                    </Button>
                  </Td>

                  <Td className="px-5 py-3.5 font-semibold text-fg">
                    {k.totalRequests.toLocaleString()}
                  </Td>

                  <Td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center space-x-1.5">
                      <IconButton
                        label="Edit key limits, quotas & name"
                        icon={<Edit3 className="w-3.5 h-3.5" />}
                        variant="secondary"
                        size="sm"
                        onClick={() => openEditSecretModal(k)}
                        className="text-fg-muted hover:text-brand-300"
                      />

                      <IconButton
                        label="Rotate / Regenerate secret key string (sk-neko-...)"
                        icon={<RotateCw className="w-3.5 h-3.5" />}
                        variant="secondary"
                        size="sm"
                        onClick={() => openRotateSecretModal(k)}
                        className="text-fg-muted hover:text-warning-fg"
                      />

                      <IconButton
                        label="Manage allowed providers & routing for this key"
                        icon={<Sliders className="w-3.5 h-3.5" />}
                        variant="secondary"
                        size="sm"
                        onClick={() => setActivePermKey(k)}
                        className="text-fg-muted hover:text-brand-300"
                      />

                      {hasTokenLimit && (
                        <IconButton
                          label="Reset used token quota back to 0"
                          icon={<RotateCcw className="w-3.5 h-3.5" />}
                          variant="ghost"
                          size="sm"
                          onClick={() => handleResetSecretQuota(k.id)}
                          className="text-fg-subtle hover:bg-brand-subtle hover:text-brand-400"
                        />
                      )}

                      <IconButton
                        label="Delete secret key"
                        icon={<Trash2 className="w-3.5 h-3.5" />}
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteSecretKey(k.id)}
                        className="text-fg-subtle hover:bg-danger-bg hover:text-danger-fg"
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
