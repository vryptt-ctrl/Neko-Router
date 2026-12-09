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
  ToggleLeft,
  ToggleRight,
  Trash2,
  Zap,
} from "lucide-react";
import type React from "react";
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
      <button
        type="button"
        onClick={openCreateSecretModal}
        className="skeuo-btn-primary inline-flex items-center space-x-1.5 px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer"
      >
        <Plus className="w-4 h-4" />
        <span>Generate Secret Key</span>
      </button>
    </div>

    {/* Bulk Action Bar for Secret Keys */}
    {selectedSecretIds.size > 0 && (
      <div className="flex items-center justify-between p-2.5 rounded-xl bg-danger-bg border border-danger-border text-xs">
        <span className="font-bold text-danger-fg">
          {selectedSecretIds.size} secret key(s) selected
        </span>
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={handleDeleteSelectedSecrets}
            disabled={deletingSecretBatch}
            className="px-3 py-1 rounded-lg skeuo-btn-danger text-fg font-bold flex items-center space-x-1.5 cursor-pointer shadow-xs disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Selected ({selectedSecretIds.size})</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedSecretIds(new Set())}
            className="px-2.5 py-1 rounded-lg skeuo-btn text-xs font-medium cursor-pointer"
          >
            Deselect All
          </button>
        </div>
      </div>
    )}

    <div className="skeuo-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-line bg-surface-2 text-fg-subtle font-medium">
            <tr>
              <th className="w-10 pl-4 pr-1 py-3">
                <input
                  type="checkbox"
                  checked={secretKeys.length > 0 && selectedSecretIds.size === secretKeys.length}
                  ref={(el) => {
                    if (el)
                      el.indeterminate =
                        selectedSecretIds.size > 0 && selectedSecretIds.size < secretKeys.length;
                  }}
                  onChange={(e) => {
                    if (e.target.checked)
                      setSelectedSecretIds(new Set(secretKeys.map((k) => k.id)));
                    else setSelectedSecretIds(new Set());
                  }}
                  className="rounded border-line text-brand-400 focus:ring-ring cursor-pointer"
                />
              </th>
              <th className="px-5 py-3">Label / Name</th>
              <th className="px-5 py-3">Secret Key</th>
              <th className="px-5 py-3">Parent API Key</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3">Permitted Providers & Routing</th>
              <th className="px-5 py-3">Token Quota</th>
              <th className="px-5 py-3">Rate Limit</th>
              <th className="px-5 py-3">Requests</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle text-fg-muted">
            {secretKeys.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-5 py-12 text-center text-fg-subtle">
                  <Key className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  <p className="font-medium">No secret keys configured yet</p>
                  <p className="text-[11px] mt-1">
                    Generate a secret key to grant AI clients access to Neko-Router's proxy
                    endpoints.
                  </p>
                </td>
              </tr>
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
                  <tr key={k.id} className="hover:bg-surface-3 transition-colors">
                    <td className="pl-4 pr-1 py-3.5">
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
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-fg">
                      <div className="flex items-center space-x-2">
                        <span>{k.name}</span>
                        {k.isFollowUpstream && (
                          <span className="inline-flex items-center space-x-1 px-1.5 py-0.2 rounded text-[10px] font-bold bg-success-bg text-success-fg border border-success-border">
                            <span>Follow Upstream</span>
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-fg-subtle">
                      {isKeyPassThrough ||
                      k.key === "bb-default" ||
                      k.key?.startsWith("bb-default") ? (
                        <div className="flex items-center space-x-2">
                          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded text-[11px] font-bold bg-brand-subtle text-brand-300 border border-brand-500">
                            <Radio className="w-3 h-3 text-brand-300 animate-pulse" />
                            <span>Pass-Through</span>
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center space-x-2">
                          <span className="skeuo-card-subtle px-2 py-0.5 rounded text-[11px]">
                            {k.displayKey}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(k.key, k.id)}
                            className="p-1 rounded text-fg-subtle hover:text-fg transition-colors cursor-pointer"
                            title="Copy secret key"
                          >
                            {isCopied ? (
                              <Check className="w-3.5 h-3.5 text-success-fg" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      )}
                    </td>

                    {/* Parent API Key Badge */}
                    <td className="px-5 py-3.5">
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded bg-success-bg text-success-fg border border-success-border text-[11px] font-medium font-mono">
                        <Shield className="w-3 h-3 text-success-fg" />
                        <span>{k.apiKeyName || "Unassigned"}</span>
                      </span>
                    </td>

                    <td className="px-5 py-3.5">
                      <button
                        type="button"
                        onClick={() => handleToggleSecretKey(k)}
                        className="flex items-center space-x-1.5 focus:outline-none cursor-pointer"
                      >
                        {k.isActive ? (
                          <>
                            <ToggleRight className="w-5 h-5 text-success-fg" />
                            <span className="text-[11px] font-medium text-success-fg">Active</span>
                          </>
                        ) : (
                          <>
                            <ToggleLeft className="w-5 h-5 text-fg-subtle" />
                            <span className="text-[11px] font-medium text-fg-subtle">Disabled</span>
                          </>
                        )}
                      </button>
                    </td>

                    {/* Permitted Providers & Round Robin */}
                    <td className="px-5 py-3.5">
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
                          <span
                            className="text-[9px] px-1.5 py-0.2 rounded bg-brand-subtle text-brand-300 font-bold border border-brand-500 flex items-center space-x-0.5"
                            title="Round-robin enabled across allowed providers that support the same model"
                          >
                            <RotateCw className="w-2.5 h-2.5 inline mr-0.5" />
                            <span>RR</span>
                          </span>
                        ) : (
                          <span
                            className="text-[9px] px-1.5 py-0.2 rounded bg-surface-4 text-fg-subtle font-medium border border-line-strong"
                            title="Primary provider only"
                          >
                            Primary
                          </span>
                        )}
                      </button>
                    </td>

                    <td
                      className="px-5 py-3.5 min-w-40 cursor-pointer hover:bg-surface-3 rounded transition-colors group"
                      title="Click to edit token quota"
                    >
                      <button
                        type="button"
                        onClick={() => openEditSecretModal(k)}
                        className="w-full text-left cursor-pointer"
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
                      </button>
                    </td>

                    <td
                      className="px-5 py-3.5 text-[11px] cursor-pointer hover:bg-surface-3 rounded transition-colors group"
                      title="Click to edit rate limit"
                    >
                      <button
                        type="button"
                        onClick={() => openEditSecretModal(k)}
                        className="w-full text-left cursor-pointer"
                      >
                        {k.rateLimit ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-surface-3 text-fg-muted font-medium group-hover:border group-hover:border-brand-500">
                            <Gauge className="w-3 h-3 mr-1 text-fg-subtle" />
                            {k.rateLimit} req/m
                          </span>
                        ) : (
                          <span className="text-fg-subtle group-hover:text-brand-400 transition-colors">
                            Unlimited
                          </span>
                        )}
                      </button>
                    </td>

                    <td className="px-5 py-3.5 font-semibold text-fg">
                      {k.totalRequests.toLocaleString()}
                    </td>

                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center space-x-1.5">
                        <button
                          type="button"
                          onClick={() => openEditSecretModal(k)}
                          className="p-1.5 rounded-md skeuo-btn text-fg-muted hover:text-brand-300 cursor-pointer transition-colors"
                          title="Edit key limits, quotas & name"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => openRotateSecretModal(k)}
                          className="p-1.5 rounded-md skeuo-btn text-fg-muted hover:text-warning-fg cursor-pointer transition-colors"
                          title="Rotate / Regenerate secret key string (sk-neko-...)"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setActivePermKey(k)}
                          className="p-1.5 rounded-md skeuo-btn text-fg-muted hover:text-brand-300 cursor-pointer transition-colors"
                          title="Manage allowed providers & routing for this key"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                        </button>

                        {hasTokenLimit && (
                          <button
                            type="button"
                            onClick={() => handleResetSecretQuota(k.id)}
                            className="p-1.5 rounded-md text-fg-subtle hover:text-brand-400 hover:bg-brand-subtle transition-colors cursor-pointer"
                            title="Reset used token quota back to 0"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDeleteSecretKey(k.id)}
                          className="p-1.5 rounded-md text-fg-subtle hover:text-danger-fg hover:bg-danger-bg transition-colors cursor-pointer"
                          title="Delete secret key"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  </div>
);
