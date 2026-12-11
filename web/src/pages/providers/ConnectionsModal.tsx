import {
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  Rocket,
  RotateCw,
  Trash2,
  UploadCloud,
  Wifi,
  X,
  XCircle,
} from "lucide-react";
import type React from "react";
import {
  Badge,
  Button,
  EmptyState,
  Field,
  IconButton,
  Input,
  SkeletonRows,
  TableBody,
  TableHead,
  TableShell,
  Td,
  Textarea,
  Th,
  Toggle,
  Tr,
} from "../../components/ui";
import { useConfirm } from "../../components/ui/ConfirmDialog";
import { Modal } from "../../components/ui/Modal";
import type { UpstreamKeyEntryItem, UpstreamKeyItem } from "../../lib/api";
import { GithubIcon, OpenAIIcon } from "./icons";

export type ConnectionTestStatus = {
  testing?: boolean;
  success?: boolean;
  latencyMs?: number;
  error?: string;
};

interface ConnectionsModalProps {
  upstream: UpstreamKeyItem;
  connectionsList: UpstreamKeyEntryItem[];
  loadingConnections: boolean;
  keyTestStatus: Record<string, ConnectionTestStatus>;
  testingOneByOne: boolean;
  selectedConnKeyIds: Set<string>;
  setSelectedConnKeyIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  deletingBatch: boolean;
  copiedKeyId: string | null;
  revealedKeyIds: Record<string, boolean>;
  editingKeyId: string | null;
  setEditingKeyId: (value: string | null) => void;
  editingKeyName: string;
  setEditingKeyName: (value: string) => void;
  isAddingConnection: boolean;
  setIsAddingConnection: (value: boolean) => void;
  newConnName: string;
  setNewConnName: (value: string) => void;
  newConnKey: string;
  setNewConnKey: (value: string) => void;
  newConnActive: boolean;
  setNewConnActive: (value: boolean) => void;
  addingConnError: string;
  isMassImportOpen: boolean;
  setIsMassImportOpen: (value: boolean) => void;
  massImportText: string;
  setMassImportText: (value: string) => void;
  massImportPrefix: string;
  setMassImportPrefix: (value: string) => void;
  massImportActive: boolean;
  setMassImportActive: (value: boolean) => void;
  massImportSkipDuplicates: boolean;
  setMassImportSkipDuplicates: (value: boolean) => void;
  massImportLoading: boolean;
  massImportError: string;
  setMassImportError: (value: string) => void;
  massImportSuccess: string;
  setMassImportSuccess: (value: string) => void;
  detectedKeysCount: number;
  onMassImport: (e: React.FormEvent) => void;
  onSaveNewConnection: (e: React.FormEvent) => void;
  onDeleteSelected: () => void;
  onTestAll: () => void;
  onTestKey: (id: string) => void;
  onToggleKey: (id: string, isActive: boolean) => void;
  onDeleteKey: (id: string, name: string) => void;
  onSaveRenameKey: (id: string) => void;
  onStartRenameKey: (id: string, name: string) => void;
  onToggleRevealKey: (id: string) => void;
  onCopyKey: (id: string, key: string) => void;
  onToggleRoundRobin: () => void;
  onOpenModels: () => void;
  onStartCopilotOAuth: () => void;
  onStartAntigravityOAuth: () => void;
  onStartCodexOAuth: () => void;
  onDeleteProvider: () => void;
  onClose: () => void;
}

export const ConnectionsModal: React.FC<ConnectionsModalProps> = ({
  upstream,
  connectionsList,
  loadingConnections,
  keyTestStatus,
  testingOneByOne,
  selectedConnKeyIds,
  setSelectedConnKeyIds,
  deletingBatch,
  copiedKeyId,
  revealedKeyIds,
  editingKeyId,
  setEditingKeyId,
  editingKeyName,
  setEditingKeyName,
  isAddingConnection,
  setIsAddingConnection,
  newConnName,
  setNewConnName,
  newConnKey,
  setNewConnKey,
  newConnActive,
  setNewConnActive,
  addingConnError,
  isMassImportOpen,
  setIsMassImportOpen,
  massImportText,
  setMassImportText,
  massImportPrefix,
  setMassImportPrefix,
  massImportActive,
  setMassImportActive,
  massImportSkipDuplicates,
  setMassImportSkipDuplicates,
  massImportLoading,
  massImportError,
  setMassImportError,
  massImportSuccess,
  setMassImportSuccess,
  detectedKeysCount,
  onMassImport,
  onSaveNewConnection,
  onDeleteSelected,
  onTestAll,
  onTestKey,
  onToggleKey,
  onDeleteKey,
  onSaveRenameKey,
  onStartRenameKey,
  onToggleRevealKey,
  onCopyKey,
  onToggleRoundRobin,
  onOpenModels,
  onStartCopilotOAuth,
  onStartAntigravityOAuth,
  onStartCodexOAuth,
  onDeleteProvider,
  onClose,
}) => {
  const confirmDialog = useConfirm();
  return (
    <Modal
      open={true}
      onClose={onClose}
      ariaLabel={`${upstream.name} connections`}
      maxWidth="max-w-3xl"
      className="flex max-h-[88vh] flex-col overflow-hidden"
    >
      {(() => {
        const isCopilotProvider =
          upstream.name.toLowerCase().includes("copilot") ||
          Boolean(upstream.baseUrl?.includes("githubcopilot.com"));

        const isAntigravityProvider =
          upstream.name.toLowerCase().includes("antigravity") ||
          Boolean(upstream.baseUrl?.includes("cloudcode-pa.googleapis.com"));

        const isCodexProvider =
          upstream.name.toLowerCase().includes("codex") ||
          Boolean(upstream.baseUrl?.includes("chatgpt.com/backend-api/codex"));

        const isAccountProvider = isCopilotProvider || isAntigravityProvider || isCodexProvider;
        const activeCount = connectionsList.filter((k) => k.isActive).length;

        return (
          <>
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control border border-line bg-surface-2 text-fg-muted">
                  {isCopilotProvider ? (
                    <GithubIcon className="h-4 w-4" />
                  ) : isAntigravityProvider ? (
                    <Rocket className="h-4 w-4" />
                  ) : isCodexProvider ? (
                    <OpenAIIcon className="h-4 w-4" />
                  ) : (
                    <KeyRound className="h-4 w-4" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate text-body font-semibold text-fg">
                      {isCopilotProvider
                        ? "GitHub Copilot Accounts"
                        : isAntigravityProvider
                          ? "Antigravity Google Accounts"
                          : isCodexProvider
                            ? "OpenAI Codex Accounts"
                            : `${upstream.name} Keys`}
                    </h3>
                    <Badge tone="neutral" className="shrink-0 uppercase tracking-wider">
                      {isCopilotProvider
                        ? "OAuth Device Flow"
                        : isAntigravityProvider
                          ? "Google OAuth"
                          : isCodexProvider
                            ? "ChatGPT OAuth"
                            : upstream.provider}
                    </Badge>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-micro text-fg-subtle">
                    <span className="font-medium text-fg-muted">{upstream.name}</span>
                    <span aria-hidden="true">•</span>
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${activeCount > 0 ? "bg-success-solid" : "bg-fg-disabled"}`}
                      />
                      {activeCount} of {connectionsList.length}{" "}
                      {isAccountProvider ? "accounts active" : "keys active"}
                    </span>
                    {!isAccountProvider && upstream.baseUrl && (
                      <>
                        <span aria-hidden="true">•</span>
                        <span className="max-w-[240px] truncate font-mono">{upstream.baseUrl}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <IconButton
                label="Close"
                icon={<X className="h-4 w-4" />}
                variant="ghost"
                onClick={onClose}
                className="shrink-0"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-3">
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onToggleRoundRobin}
                  className="gap-1.5 whitespace-nowrap"
                  title="Toggle round-robin load balancing across active keys"
                >
                  <RotateCw className="h-3 w-3" />
                  <span>Round-Robin: {upstream.roundRobin !== false ? "ON" : "OFF"}</span>
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${upstream.roundRobin !== false ? "bg-success-solid" : "bg-fg-disabled"}`}
                  />
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onTestAll}
                  disabled={testingOneByOne || connectionsList.length === 0}
                  className="gap-1.5 whitespace-nowrap"
                  title="Sequentially ping and verify every key or account in this pool"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingOneByOne ? "animate-spin" : ""}`} />
                  <span>{testingOneByOne ? "Testing..." : "Test All"}</span>
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenModels()}
                  className="gap-1.5 whitespace-nowrap"
                  title="Manage models for this provider"
                >
                  <Cpu className="h-3.5 w-3.5" />
                  <span className="font-mono tabular-nums">
                    Models ({upstream.totalModelsCount || upstream.models?.length || 0})
                  </span>
                </Button>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setIsMassImportOpen(!isMassImportOpen);
                    setIsAddingConnection(false);
                    setMassImportError("");
                    setMassImportSuccess("");
                  }}
                  className="gap-1.5 whitespace-nowrap"
                  aria-pressed={isMassImportOpen}
                  title="Import multiple credentials in bulk"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>Bulk Import</span>
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setIsAddingConnection(!isAddingConnection);
                    setIsMassImportOpen(false);
                  }}
                  className="gap-1.5 whitespace-nowrap"
                  aria-pressed={isAddingConnection}
                  title="Add account token or key manually"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isAccountProvider ? "Manual Token" : "Add Key"}</span>
                </Button>

                {isCopilotProvider && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => onStartCopilotOAuth()}
                    className="gap-1.5 whitespace-nowrap"
                    title="Connect a GitHub account via OAuth device flow"
                  >
                    <GithubIcon className="h-3.5 w-3.5" />
                    <span>Connect GitHub</span>
                  </Button>
                )}
                {isAntigravityProvider && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => onStartAntigravityOAuth()}
                    className="gap-1.5 whitespace-nowrap"
                    title="Connect a Google account via OAuth"
                  >
                    <Rocket className="h-3.5 w-3.5" />
                    <span>Connect Google</span>
                  </Button>
                )}
                {isCodexProvider && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => onStartCodexOAuth()}
                    className="gap-1.5 whitespace-nowrap"
                    title="Connect an OpenAI account via OAuth"
                  >
                    <OpenAIIcon className="h-3.5 w-3.5" />
                    <span>Connect OpenAI</span>
                  </Button>
                )}
              </div>
            </div>
          </>
        );
      })()}

      {isMassImportOpen && (
        <form
          onSubmit={onMassImport}
          className="mt-3 space-y-3 rounded-card border border-line bg-surface-2 p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <UploadCloud className="h-4 w-4 shrink-0 text-fg-subtle" />
              <span className="truncate text-body-sm font-semibold text-fg">
                Mass import accounts / keys
              </span>
              <Badge tone="neutral" className="shrink-0 font-mono tabular-nums">
                {detectedKeysCount} detected
              </Badge>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsMassImportOpen(false)}
              className="shrink-0"
            >
              Cancel
            </Button>
          </div>

          {massImportError && (
            <div className="rounded-control border border-danger-border bg-danger-bg px-2 py-1.5 text-micro text-danger-fg">
              {massImportError}
            </div>
          )}

          {massImportSuccess && (
            <div className="flex items-center gap-1.5 rounded-control border border-success-border bg-success-bg px-2 py-1.5 text-micro text-success-fg">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{massImportSuccess}</span>
            </div>
          )}

          <div>
            <Textarea
              rows={5}
              required
              value={massImportText}
              onChange={(e) => {
                setMassImportText(e.target.value);
                setMassImportError("");
                setMassImportSuccess("");
              }}
              placeholder={
                upstream.name.toLowerCase().includes("copilot") ||
                upstream.baseUrl?.includes("githubcopilot.com")
                  ? "@user1:ghu_...\n@user2:ghu_...\nor paste ghu_ tokens directly, one per line..."
                  : "Paste hundreds of keys here (one key per line, comma-separated, or Label: Key)\nsk-proj-abc123456789...\nsk-proj-def987654321...\nBackup Key 3: sk-proj-111..."
              }
              className="bg-canvas font-mono"
            />
            <p className="mt-1 text-micro text-fg-subtle">
              Supports <code>@user:ghu_token</code> or a raw token per line.
            </p>
          </div>

          <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-3">
            <Field label="Prefix / default label" htmlFor="mass-import-prefix">
              <Input
                id="mass-import-prefix"
                type="text"
                value={massImportPrefix}
                onChange={(e) => setMassImportPrefix(e.target.value)}
                placeholder={
                  upstream.name.toLowerCase().includes("copilot") ? "@github-user" : "e.g. API Key"
                }
              />
            </Field>

            <div className="flex items-center gap-3 pt-2 sm:pt-4">
              <label className="flex cursor-pointer items-center gap-1.5 text-meta text-fg-muted">
                <input
                  type="checkbox"
                  checked={massImportActive}
                  onChange={(e) => setMassImportActive(e.target.checked)}
                  className="h-3.5 w-3.5 cursor-pointer rounded border-line accent-brand-500"
                />
                <span>Active by default</span>
              </label>
            </div>

            <div className="flex items-center gap-3 pt-2 sm:pt-4">
              <label className="flex cursor-pointer items-center gap-1.5 text-meta text-fg-muted">
                <input
                  type="checkbox"
                  checked={massImportSkipDuplicates}
                  onChange={(e) => setMassImportSkipDuplicates(e.target.checked)}
                  className="h-3.5 w-3.5 cursor-pointer rounded border-line accent-brand-500"
                />
                <span>Skip duplicates</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <Button
              type="submit"
              variant="primary"
              disabled={massImportLoading || detectedKeysCount === 0}
              loading={massImportLoading}
              className="gap-1.5"
            >
              {massImportLoading ? (
                <span>Importing...</span>
              ) : (
                <>
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>
                    Import {detectedKeysCount}{" "}
                    {upstream.name.toLowerCase().includes("copilot") ? "Accounts" : "Keys"}
                  </span>
                </>
              )}
            </Button>
          </div>
        </form>
      )}

      {isAddingConnection && (
        <form
          onSubmit={onSaveNewConnection}
          className="mt-3 space-y-2.5 rounded-card border border-line bg-surface-2 p-3.5"
        >
          <div className="flex items-center justify-between gap-2 text-body-sm font-semibold text-fg">
            <span className="truncate">
              {upstream.name.toLowerCase().includes("copilot")
                ? "Add GitHub Copilot account (token)"
                : "Add new connection key"}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsAddingConnection(false)}
              className="shrink-0"
            >
              Cancel
            </Button>
          </div>

          {addingConnError && (
            <div className="rounded-control border border-danger-border bg-danger-bg px-2 py-1.5 text-micro text-danger-fg">
              {addingConnError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input
              type="text"
              placeholder={
                upstream.name.toLowerCase().includes("copilot")
                  ? "GitHub username (e.g. @octocat)"
                  : "Key label (e.g. Backup Key)"
              }
              value={newConnName}
              onChange={(e) => setNewConnName(e.target.value)}
            />
            <Input
              type="password"
              required
              placeholder={
                upstream.name.toLowerCase().includes("copilot")
                  ? "GitHub user token (ghu_...)"
                  : "API key (sk-...)"
              }
              value={newConnKey}
              onChange={(e) => setNewConnKey(e.target.value)}
              className="font-mono"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <label className="flex cursor-pointer items-center gap-1.5 text-meta text-fg-subtle">
              <input
                type="checkbox"
                checked={newConnActive}
                onChange={(e) => setNewConnActive(e.target.checked)}
                className="h-3.5 w-3.5 cursor-pointer rounded border-line accent-brand-500"
              />
              <span>Active immediately</span>
            </label>
            <Button type="submit" variant="primary" size="sm">
              {upstream.name.toLowerCase().includes("copilot") ? "Save account" : "Save key"}
            </Button>
          </div>
        </form>
      )}

      {connectionsList.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-surface-2 px-3 py-2 text-micro">
          <div className="flex items-center gap-2.5">
            <label className="flex cursor-pointer select-none items-center gap-2 font-medium text-fg-muted">
              <input
                type="checkbox"
                checked={
                  connectionsList.length > 0 && selectedConnKeyIds.size === connectionsList.length
                }
                ref={(el) => {
                  if (el) {
                    el.indeterminate =
                      selectedConnKeyIds.size > 0 &&
                      selectedConnKeyIds.size < connectionsList.length;
                  }
                }}
                onChange={(e) => {
                  if (e.target.checked) {
                    setSelectedConnKeyIds(new Set(connectionsList.map((c) => c.id)));
                  } else {
                    setSelectedConnKeyIds(new Set());
                  }
                }}
                className="h-3.5 w-3.5 cursor-pointer rounded border-line accent-brand-500"
              />
              <span>Select all</span>
            </label>
            {selectedConnKeyIds.size > 0 && (
              <Badge tone="neutral" className="font-mono tabular-nums">
                {selectedConnKeyIds.size} of {connectionsList.length} selected
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2">
            {selectedConnKeyIds.size > 0 ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={onDeleteSelected}
                disabled={deletingBatch}
                loading={deletingBatch}
                className="gap-1.5"
                title="Delete all selected keys in one go"
              >
                {!deletingBatch && <Trash2 className="h-3.5 w-3.5" />}
                <span>Delete selected ({selectedConnKeyIds.size})</span>
              </Button>
            ) : (
              <span className="font-mono tabular-nums text-fg-subtle">
                {connectionsList.length} connection{connectionsList.length > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="mt-2 min-h-[220px] flex-1 overflow-auto rounded-card border border-line">
        {loadingConnections ? (
          <div className="p-3">
            <SkeletonRows rows={3} />
          </div>
        ) : connectionsList.length === 0 ? (
          <EmptyState
            icon={<KeyRound className="h-7 w-7" />}
            title="No credentials configured yet"
            description="Connect an account via OAuth or add a token/key above to activate this provider."
          />
        ) : (
          <TableShell>
            <TableHead>
              <Tr className="hover:bg-transparent">
                <Th className="w-10">
                  <span className="sr-only">Select</span>
                </Th>
                <Th>Account / key</Th>
                <Th>Credential</Th>
                <Th>Test</Th>
                <Th>Active</Th>
                <Th className="text-right">Actions</Th>
              </Tr>
            </TableHead>
            <TableBody>
              {connectionsList.map((conn, idx) => {
                const testInfo = keyTestStatus[conn.id];
                const isCop =
                  upstream.name.toLowerCase().includes("copilot") ||
                  Boolean(upstream.baseUrl?.includes("githubcopilot.com"));
                const isAnti =
                  upstream.name.toLowerCase().includes("antigravity") ||
                  Boolean(upstream.baseUrl?.includes("cloudcode-pa.googleapis.com"));
                const isCdx =
                  upstream.name.toLowerCase().includes("codex") ||
                  Boolean(upstream.baseUrl?.includes("chatgpt.com/backend-api/codex"));
                const isAcc = isCop || isAnti || isCdx;

                return (
                  <Tr key={conn.id}>
                    <Td>
                      <input
                        type="checkbox"
                        checked={selectedConnKeyIds.has(conn.id)}
                        onChange={(e) => {
                          e.stopPropagation();
                          setSelectedConnKeyIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(conn.id)) {
                              next.delete(conn.id);
                            } else {
                              next.add(conn.id);
                            }
                            return next;
                          });
                        }}
                        className="h-3.5 w-3.5 cursor-pointer rounded border-line accent-brand-500"
                      />
                    </Td>

                    <Td>
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control border border-line bg-surface-2 text-fg-muted">
                          {isCop ? (
                            <GithubIcon className="h-3.5 w-3.5" />
                          ) : isAnti ? (
                            <Rocket className="h-3.5 w-3.5" />
                          ) : isCdx ? (
                            <OpenAIIcon className="h-3.5 w-3.5" />
                          ) : (
                            <KeyRound className="h-3.5 w-3.5" />
                          )}
                        </span>

                        <div className="min-w-0 flex-1">
                          {editingKeyId === conn.id ? (
                            <div className="flex items-center gap-1.5">
                              <Input
                                type="text"
                                value={editingKeyName}
                                onChange={(e) => setEditingKeyName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") onSaveRenameKey(conn.id);
                                  if (e.key === "Escape") setEditingKeyId(null);
                                }}
                                className="h-7 py-0 font-mono"
                              />
                              <IconButton
                                label="Save name"
                                icon={<Check className="h-3.5 w-3.5" />}
                                variant="ghost"
                                size="sm"
                                onClick={() => onSaveRenameKey(conn.id)}
                              />
                              <IconButton
                                label="Cancel"
                                icon={<X className="h-3.5 w-3.5" />}
                                variant="ghost"
                                size="sm"
                                onClick={() => setEditingKeyId(null)}
                              />
                            </div>
                          ) : (
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-body-sm font-medium text-fg">
                                {conn.name ||
                                  (isAnti
                                    ? `Antigravity Account #${idx + 1}`
                                    : isCop
                                      ? `Copilot Account #${idx + 1}`
                                      : isCdx
                                        ? `Codex Account #${idx + 1}`
                                        : `API Key #${idx + 1}`)}
                              </span>
                              <IconButton
                                label="Rename account label"
                                icon={<Edit3 className="h-3 w-3" />}
                                variant="ghost"
                                size="sm"
                                onClick={() => onStartRenameKey(conn.id, conn.name || "")}
                                className="text-fg-subtle opacity-70 hover:text-fg hover:opacity-100"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </Td>

                    <Td>
                      <div className="flex min-w-0 items-center gap-1.5 font-mono text-micro text-fg-subtle">
                        <span className="shrink-0">
                          {isAcc ? `Account #${idx + 1}` : `Key #${idx + 1}`}
                        </span>
                        <span aria-hidden="true">•</span>
                        <span className="max-w-[180px] select-all truncate">
                          {revealedKeyIds[conn.id] && conn.key
                            ? conn.key
                            : conn.maskedKey ||
                              (conn.key
                                ? `${conn.key.slice(0, 6)}••••••••${conn.key.slice(-4)}`
                                : "••••••••••••")}
                        </span>
                        {conn.key && (
                          <IconButton
                            label={revealedKeyIds[conn.id] ? "Hide secret" : "Reveal secret"}
                            icon={
                              revealedKeyIds[conn.id] ? (
                                <EyeOff className="h-3 w-3" />
                              ) : (
                                <Eye className="h-3 w-3" />
                              )
                            }
                            variant="ghost"
                            size="sm"
                            onClick={() => onToggleRevealKey(conn.id)}
                            className="shrink-0"
                          />
                        )}
                        {conn.key && (
                          <IconButton
                            label="Copy token"
                            icon={
                              copiedKeyId === conn.id ? (
                                <Check className="h-3 w-3 text-success-fg" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )
                            }
                            variant="ghost"
                            size="sm"
                            onClick={() => onCopyKey(conn.id, conn.key!)}
                            className="shrink-0"
                          />
                        )}
                      </div>
                    </Td>

                    <Td>
                      <div className="flex items-center gap-1.5">
                        {testInfo && !testInfo.testing && (
                          <span title={testInfo.error}>
                            <Badge
                              tone={testInfo.success ? "success" : "danger"}
                              className="gap-1 font-mono tabular-nums"
                            >
                              {testInfo.success ? (
                                <>
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>{testInfo.latencyMs}ms</span>
                                </>
                              ) : (
                                <>
                                  <XCircle className="h-3 w-3" />
                                  <span>Failed</span>
                                </>
                              )}
                            </Badge>
                          </span>
                        )}
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => onTestKey(conn.id)}
                          disabled={testInfo?.testing}
                          className="gap-1"
                          title="Test this single connection"
                        >
                          <Wifi className={`h-3 w-3 ${testInfo?.testing ? "animate-pulse" : ""}`} />
                          <span>{testInfo?.testing ? "Testing" : "Test"}</span>
                        </Button>
                      </div>
                    </Td>

                    <Td>
                      <Toggle
                        checked={conn.isActive}
                        onChange={() => onToggleKey(conn.id, conn.isActive)}
                        label={conn.isActive ? "Disable this account" : "Enable this account"}
                      />
                    </Td>

                    <Td className="border-l border-line-subtle text-right">
                      <IconButton
                        label="Delete this key"
                        icon={<Trash2 className="h-3.5 w-3.5" />}
                        variant="ghost"
                        size="sm"
                        onClick={() => onDeleteKey(conn.id, conn.name)}
                        className="hover:bg-danger-bg hover:text-danger-fg"
                      />
                    </Td>
                  </Tr>
                );
              })}
            </TableBody>
          </TableShell>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-micro">
        <Button
          type="button"
          variant="secondary"
          onClick={async () => {
            const ok = await confirmDialog({
              title: "Delete provider?",
              message: `Are you sure you want to completely delete "${upstream.name}" provider?`,
              tone: "danger",
              confirmLabel: "Delete",
            });
            if (ok) {
              onDeleteProvider();
              onClose();
            }
          }}
          className="gap-1 border-danger-border text-danger-fg hover:bg-danger-bg"
          title="Delete this entire upstream provider"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Delete provider</span>
        </Button>
        <div className="flex items-center gap-3">
          <span className="font-mono tabular-nums text-fg-subtle">
            {connectionsList.filter((k) => k.isActive).length} active connections
          </span>
          <Button type="button" variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Modal>
  );
};
