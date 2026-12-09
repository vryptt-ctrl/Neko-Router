import {
  Check,
  Copy,
  Edit3,
  Key,
  Plus,
  RotateCw,
  Terminal,
  ToggleLeft,
  ToggleRight,
  Trash2,
} from "lucide-react";
import type React from "react";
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
}) => (
  <div className="space-y-4">
    <div className="flex items-center justify-between">
      <div>
        <h3 className="text-sm font-bold text-fg">Router Integration API Keys</h3>
        <p className="text-[11px] text-fg-subtle">
          Master keys used for programmatic management, router automation, and owning secret keys.
        </p>
      </div>
      <button
        type="button"
        onClick={openCreateApiKeyModal}
        className="skeuo-btn-primary inline-flex items-center space-x-1.5 px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer"
      >
        <Plus className="w-4 h-4" />
        <span>Create Router API Key</span>
      </button>
    </div>

    {/* Bulk Action Bar for Router API Keys */}
    {selectedRouterKeyIds.size > 0 && (
      <div className="flex items-center justify-between p-2.5 rounded-xl bg-danger-bg border border-danger-border text-xs">
        <span className="font-bold text-danger-fg">
          {selectedRouterKeyIds.size} router API key(s) selected
        </span>
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={handleDeleteSelectedRouterKeys}
            disabled={deletingRouterBatch}
            className="px-3 py-1 rounded-lg skeuo-btn-danger text-fg font-bold flex items-center space-x-1.5 cursor-pointer shadow-xs disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Selected ({selectedRouterKeyIds.size})</span>
          </button>
          <button
            type="button"
            onClick={() => setSelectedRouterKeyIds(new Set())}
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
                  checked={
                    routerApiKeys.length > 0 && selectedRouterKeyIds.size === routerApiKeys.length
                  }
                  ref={(el) => {
                    if (el)
                      el.indeterminate =
                        selectedRouterKeyIds.size > 0 &&
                        selectedRouterKeyIds.size < routerApiKeys.length;
                  }}
                  onChange={(e) => {
                    if (e.target.checked)
                      setSelectedRouterKeyIds(new Set(routerApiKeys.map((k) => k.id)));
                    else setSelectedRouterKeyIds(new Set());
                  }}
                  className="rounded border-line text-brand-400 focus:ring-ring cursor-pointer"
                />
              </th>
              <th className="px-5 py-3">Key Name</th>
              <th className="px-5 py-3">Integration API Key</th>
              <th className="px-5 py-3">Description</th>
              <th className="px-5 py-3">Owned Secret Keys</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3">Created</th>
              <th className="px-5 py-3">Last Used</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle text-fg-muted">
            {routerApiKeys.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-5 py-12 text-center text-fg-subtle">
                  <Terminal className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  <p className="font-medium">No router integration API keys found</p>
                  <p className="text-[11px] mt-1">
                    Create an API key to integrate external services or manage downstream secret
                    keys.
                  </p>
                </td>
              </tr>
            ) : (
              routerApiKeys.map((ak) => {
                const isCopied = copiedId === ak.id;
                return (
                  <tr key={ak.id} className="hover:bg-surface-3 transition-colors">
                    <td className="pl-4 pr-1 py-3.5">
                      <input
                        type="checkbox"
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
                        className="rounded border-line text-brand-400 focus:ring-ring cursor-pointer"
                      />
                    </td>
                    <td className="px-5 py-3.5 font-semibold text-fg">{ak.name}</td>
                    <td className="px-5 py-3.5 font-mono text-fg-subtle">
                      <div className="flex items-center space-x-2">
                        <span className="skeuo-card-subtle px-2 py-0.5 rounded text-[11px]">
                          {ak.displayKey}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(ak.key, ak.id)}
                          className="p-1 rounded text-fg-subtle hover:text-fg transition-colors cursor-pointer"
                          title="Copy API key"
                        >
                          {isCopied ? (
                            <Check className="w-3.5 h-3.5 text-success-fg" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-fg-subtle max-w-xs truncate">
                      {ak.description || "—"}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-brand-subtle text-brand-300 border border-brand-500 text-[11px] font-bold">
                        <Key className="w-3 h-3" />
                        <span>
                          {ak.secretKeysCount} Secret {ak.secretKeysCount === 1 ? "Key" : "Keys"}
                        </span>
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <button
                        type="button"
                        onClick={() => handleToggleApiKey(ak)}
                        className="flex items-center space-x-1.5 focus:outline-none cursor-pointer"
                      >
                        {ak.isActive ? (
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
                    <td className="px-5 py-3.5 text-fg-subtle text-[11px]">
                      {new Date(ak.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-5 py-3.5 text-fg-subtle text-[11px]">
                      {ak.lastUsedAt ? new Date(ak.lastUsedAt).toLocaleDateString() : "Never"}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center space-x-1.5">
                        <button
                          type="button"
                          onClick={() => openEditApiKeyModal(ak)}
                          className="p-1.5 rounded-md skeuo-btn text-fg-muted hover:text-success-fg transition-colors cursor-pointer"
                          title="Edit Router API key details"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openRotateApiKeyModal(ak)}
                          className="p-1.5 rounded-md skeuo-btn text-fg-muted hover:text-warning-fg transition-colors cursor-pointer"
                          title="Rotate / Regenerate Router API key string (nr-api-...)"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(ak.key, ak.id)}
                          className="p-1.5 rounded-md skeuo-btn text-fg-muted hover:text-success-fg transition-colors cursor-pointer"
                          title="Copy API key string"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteApiKey(ak.id, ak.name)}
                          className="p-1.5 rounded-md text-fg-subtle hover:text-danger-fg hover:bg-danger-bg transition-colors cursor-pointer"
                          title="Delete API key"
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
