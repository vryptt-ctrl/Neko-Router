import { Check, Copy, Edit3, Key, Plus, RotateCw, Terminal, Trash2 } from "lucide-react";
import type React from "react";
import type { ApiKeyItem } from "../../lib/api";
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
      <Button
        variant="primary"
        onClick={openCreateApiKeyModal}
        className="h-auto gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold"
      >
        <Plus className="w-4 h-4" />
        <span>Create Router API Key</span>
      </Button>
    </div>

    {/* Bulk Action Bar for Router API Keys */}
    {selectedRouterKeyIds.size > 0 && (
      <div className="flex items-center justify-between p-2.5 rounded-xl bg-danger-bg border border-danger-border text-xs">
        <span className="font-bold text-danger-fg">
          {selectedRouterKeyIds.size} router API key(s) selected
        </span>
        <div className="flex items-center space-x-2">
          <Button
            variant="danger"
            onClick={handleDeleteSelectedRouterKeys}
            disabled={deletingRouterBatch}
            className="h-auto gap-1.5 rounded-lg px-3 py-1 font-bold text-fg shadow-xs"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Selected ({selectedRouterKeyIds.size})</span>
          </Button>
          <Button
            variant="secondary"
            onClick={() => setSelectedRouterKeyIds(new Set())}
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
            </Th>
            <Th className="px-5 py-3">Key Name</Th>
            <Th className="px-5 py-3">Integration API Key</Th>
            <Th className="px-5 py-3">Description</Th>
            <Th className="px-5 py-3">Owned Secret Keys</Th>
            <Th className="px-5 py-3">Status</Th>
            <Th className="px-5 py-3">Created</Th>
            <Th className="px-5 py-3">Last Used</Th>
            <Th className="px-5 py-3 text-right">Actions</Th>
          </Tr>
        </TableHead>
        <TableBody>
          {routerApiKeys.length === 0 ? (
            <Tr className="hover:bg-transparent">
              <Td colSpan={9} className="p-0 text-center text-fg-subtle">
                <EmptyState
                  className="px-5 py-12"
                  icon={<Terminal className="w-8 h-8" />}
                  title="No router integration API keys found"
                  description="Create an API key to integrate external services or manage downstream secret keys."
                />
              </Td>
            </Tr>
          ) : (
            routerApiKeys.map((ak) => {
              const isCopied = copiedId === ak.id;
              return (
                <Tr key={ak.id}>
                  <Td className="pl-4 pr-1 py-3.5">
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
                  </Td>
                  <Td className="px-5 py-3.5 font-semibold text-fg">{ak.name}</Td>
                  <Td className="px-5 py-3.5 font-mono text-fg-subtle">
                    <div className="flex items-center space-x-2">
                      <span className="skeuo-card-subtle px-2 py-0.5 rounded text-[11px]">
                        {ak.displayKey}
                      </span>
                      <IconButton
                        label="Copy API key"
                        icon={
                          isCopied ? (
                            <Check className="w-3.5 h-3.5 text-success-fg" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )
                        }
                        variant="ghost"
                        size="sm"
                        onClick={() => copyToClipboard(ak.key, ak.id)}
                        className="h-auto w-auto p-1 text-fg-subtle hover:text-fg"
                      />
                    </div>
                  </Td>
                  <Td className="px-5 py-3.5 text-fg-subtle max-w-xs truncate">
                    {ak.description || "—"}
                  </Td>
                  <Td className="px-5 py-3.5">
                    <Badge tone="brand" className="gap-1 px-2.5 py-0.5 text-[11px] font-bold">
                      <Key className="w-3 h-3" />
                      <span>
                        {ak.secretKeysCount} Secret {ak.secretKeysCount === 1 ? "Key" : "Keys"}
                      </span>
                    </Badge>
                  </Td>
                  <Td className="px-5 py-3.5">
                    <div className="flex items-center gap-1.5">
                      <Toggle
                        checked={Boolean(ak.isActive)}
                        onChange={() => handleToggleApiKey(ak)}
                        label={ak.isActive ? "Disable API key" : "Enable API key"}
                      />
                      <span
                        className={`text-[11px] font-medium ${
                          ak.isActive ? "text-success-fg" : "text-fg-subtle"
                        }`}
                      >
                        {ak.isActive ? "Active" : "Disabled"}
                      </span>
                    </div>
                  </Td>
                  <Td className="px-5 py-3.5 text-fg-subtle text-[11px]">
                    {new Date(ak.createdAt).toLocaleDateString()}
                  </Td>
                  <Td className="px-5 py-3.5 text-fg-subtle text-[11px]">
                    {ak.lastUsedAt ? new Date(ak.lastUsedAt).toLocaleDateString() : "Never"}
                  </Td>
                  <Td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center space-x-1.5">
                      <IconButton
                        label="Edit Router API key details"
                        icon={<Edit3 className="w-3.5 h-3.5" />}
                        variant="secondary"
                        size="sm"
                        onClick={() => openEditApiKeyModal(ak)}
                        className="text-fg-muted hover:text-success-fg"
                      />
                      <IconButton
                        label="Rotate / Regenerate Router API key string (nr-api-...)"
                        icon={<RotateCw className="w-3.5 h-3.5" />}
                        variant="secondary"
                        size="sm"
                        onClick={() => openRotateApiKeyModal(ak)}
                        className="text-fg-muted hover:text-warning-fg"
                      />
                      <IconButton
                        label="Copy API key string"
                        icon={<Copy className="w-3.5 h-3.5" />}
                        variant="secondary"
                        size="sm"
                        onClick={() => copyToClipboard(ak.key, ak.id)}
                        className="text-fg-muted hover:text-success-fg"
                      />
                      <IconButton
                        label="Delete API key"
                        icon={<Trash2 className="w-3.5 h-3.5" />}
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteApiKey(ak.id, ak.name)}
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
