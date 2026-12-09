import {
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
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
import type { UpstreamKeyEntryItem, UpstreamKeyItem } from "../../lib/api";
import { Badge, Button, Card, EmptyState, Field, IconButton, Input, Textarea, Toggle } from "../ui";
import { useConfirm } from "../ui/ConfirmDialog";
import { Modal } from "../ui/Modal";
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
      className="flex flex-col overflow-hidden max-h-[88vh] shadow-2xl rounded-2xl border border-line"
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

        return (
          <>
            {/* Clean Header with Logo, Title, Badge & Close Button */}
            <div className="flex items-start justify-between pb-3.5 border-b border-line">
              <div className="flex items-center space-x-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border shadow-xs ${isCopilotProvider ? "bg-surface-2 border-line text-fg" : isAntigravityProvider ? "bg-brand-subtle border-brand-500 text-fg" : isCodexProvider ? "bg-success-solid border-success-border text-fg-inverse" : "bg-surface-3 border-line text-fg"}`}
                >
                  {isCopilotProvider ? (
                    <GithubIcon className="w-5 h-5 text-fg" />
                  ) : isAntigravityProvider ? (
                    <Rocket className="w-5 h-5 text-brand-300" />
                  ) : isCodexProvider ? (
                    <OpenAIIcon className="w-5 h-5 text-success-fg" />
                  ) : (
                    <KeyRound className="w-5 h-5 text-brand-400" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center space-x-2">
                    <h3 className="text-base font-bold text-fg truncate">
                      {isCopilotProvider
                        ? "GitHub Copilot Accounts"
                        : isAntigravityProvider
                          ? "Antigravity Google Accounts"
                          : isCodexProvider
                            ? "OpenAI Codex Accounts"
                            : `${upstream.name} Keys`}
                    </h3>
                    <Badge
                      tone={
                        isCopilotProvider
                          ? "neutral"
                          : isAntigravityProvider
                            ? "brand"
                            : isCodexProvider
                              ? "success"
                              : "neutral"
                      }
                      className="uppercase tracking-wider shrink-0"
                    >
                      {isCopilotProvider
                        ? "OAuth Device Flow"
                        : isAntigravityProvider
                          ? "Google OAuth"
                          : isCodexProvider
                            ? "ChatGPT OAuth"
                            : upstream.provider}
                    </Badge>
                  </div>
                  <div className="flex items-center space-x-2 text-xs text-fg-subtle mt-0.5">
                    <span className="font-medium text-fg-muted">{upstream.name}</span>
                    <span>•</span>
                    <span className="inline-flex items-center">
                      <span className="w-1.5 h-1.5 rounded-full bg-success-solid mr-1.5 animate-pulse" />
                      {connectionsList.filter((k) => k.isActive).length} of {connectionsList.length}{" "}
                      {isAccountProvider ? "accounts active" : "keys active"}
                    </span>
                    {!isAccountProvider && upstream.baseUrl && (
                      <>
                        <span>•</span>
                        <span className="font-mono text-[11px] truncate max-w-[200px]">
                          {upstream.baseUrl}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <IconButton
                label="Close"
                icon={<X className="w-4 h-4" />}
                variant="ghost"
                onClick={onClose}
                className="p-1.5 rounded-lg text-fg-subtle hover:text-fg hover:bg-surface-3"
              />
            </div>

            {/* Balanced Toolbar: Pool Controls on Left, Account Actions on Right */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 py-3 border-b border-line">
              <div className="flex items-center space-x-2 shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onToggleRoundRobin}
                  className={`gap-1.5 whitespace-nowrap ${upstream.roundRobin !== false ? "bg-success-bg border-success-border text-success-fg hover:bg-success-bg" : "bg-surface-3 text-fg-subtle"}`}
                  title="Toggle round-robin load balancing across active keys"
                >
                  <RotateCw className="w-3 h-3" />
                  <span>Round-Robin: {upstream.roundRobin !== false ? "ON" : "OFF"}</span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${upstream.roundRobin !== false ? "bg-success-solid shadow-xs shadow-[0_0_6px_var(--success-border)]" : "bg-surface-4"}`}
                  />
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onTestAll}
                  disabled={testingOneByOne || connectionsList.length === 0}
                  className="gap-1.5 whitespace-nowrap"
                  title="Sequentially ping and verify every key/account in this pool"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${testingOneByOne ? "animate-spin text-brand-400" : ""}`}
                  />
                  <span>{testingOneByOne ? "Testing..." : "Test All"}</span>
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenModels()}
                  className="gap-1.5 whitespace-nowrap text-fg-muted hover:border-brand-500"
                  title="Manage models for this provider"
                >
                  <Cpu className="w-3.5 h-3.5 text-brand-300" />
                  <span>Models ({upstream.totalModelsCount || upstream.models?.length || 0})</span>
                </Button>
              </div>

              <div className="flex items-center space-x-2 shrink-0">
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
                  className={`gap-1.5 whitespace-nowrap ${isMassImportOpen ? "border-brand-500 text-brand-400" : "text-fg-subtle"}`}
                  title="Import multiple credentials in bulk"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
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
                  className={`gap-1.5 whitespace-nowrap ${isAddingConnection ? "border-brand-500 text-brand-400" : "text-fg-subtle"}`}
                  title="Add account token or key manually"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isAccountProvider ? "Manual Token" : "Add Key"}</span>
                </Button>

                {isCopilotProvider && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onStartCopilotOAuth()}
                    className="gap-1.5 font-bold whitespace-nowrap"
                    title="Connect a GitHub account via OAuth Device Flow"
                  >
                    <GithubIcon className="w-3.5 h-3.5" />
                    <span>+ Connect GitHub</span>
                  </Button>
                )}
                {isAntigravityProvider && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => onStartAntigravityOAuth()}
                    className="gap-1.5 font-bold whitespace-nowrap"
                    title="Connect a Google account via OAuth"
                  >
                    <Rocket className="w-3.5 h-3.5" />
                    <span>+ Connect Google</span>
                  </Button>
                )}
                {isCodexProvider && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => onStartCodexOAuth()}
                    className="gap-1.5 bg-success-solid font-bold text-fg-inverse whitespace-nowrap hover:bg-success-solid"
                    title="Connect an OpenAI account via OAuth"
                  >
                    <OpenAIIcon className="w-3.5 h-3.5" />
                    <span>+ Connect OpenAI</span>
                  </Button>
                )}
              </div>
            </div>
          </>
        );
      })()}

      {/* Mass Import Keys Box */}
      {isMassImportOpen && (
        <form
          onSubmit={onMassImport}
          className="my-3 p-3.5 rounded-xl border border-brand-500 bg-brand-subtle space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <UploadCloud className="w-4 h-4 text-brand-400" />
              <span className="text-xs font-bold text-fg">Mass Import Accounts / Keys</span>
              <Badge tone="brand" className="font-bold">
                ⚡ {detectedKeysCount} keys detected
              </Badge>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsMassImportOpen(false)}
              className="h-auto p-0 text-xs text-fg-subtle hover:bg-transparent hover:text-fg-muted"
            >
              Cancel
            </Button>
          </div>

          {massImportError && (
            <div className="text-[11px] text-danger-fg bg-danger-bg border border-danger-border p-2 rounded">
              {massImportError}
            </div>
          )}

          {massImportSuccess && (
            <div className="text-[11px] text-success-fg bg-success-bg border border-success-border p-2 rounded flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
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
                  ? "@user1:ghu_...\n@user2:ghu_...\natau paste token ghu_... langsung per baris..."
                  : "Paste hundreds of keys here (one key per line, or comma-separated, or Label: Key)\nsk-proj-abc123456789...\nsk-proj-def987654321...\nBackup Key 3: sk-proj-111..."
              }
              className="bg-surface-3 font-mono"
            />
            <p className="text-[10px] text-fg-subtle mt-1">
              Mendukung format <code>@user:ghu_token</code>, atau token langsung per baris.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
            <Field label="Prefix / Default Label" htmlFor="mass-import-prefix">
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

            <div className="flex items-center space-x-3 pt-2 sm:pt-4">
              <label className="flex items-center space-x-1.5 text-xs text-fg-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={massImportActive}
                  onChange={(e) => setMassImportActive(e.target.checked)}
                  className="rounded"
                />
                <span>Active by default</span>
              </label>
            </div>

            <div className="flex items-center space-x-3 pt-2 sm:pt-4">
              <label className="flex items-center space-x-1.5 text-xs text-fg-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={massImportSkipDuplicates}
                  onChange={(e) => setMassImportSkipDuplicates(e.target.checked)}
                  className="rounded"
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
              className="gap-1.5 font-semibold"
            >
              {massImportLoading ? (
                <span>Importing...</span>
              ) : (
                <>
                  <UploadCloud className="w-3.5 h-3.5" />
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

      {/* Inline Add Key Box */}
      {isAddingConnection && (
        <form
          onSubmit={onSaveNewConnection}
          className="my-3 p-3.5 rounded-xl border border-brand-500 bg-brand-subtle space-y-2.5"
        >
          <div className="text-xs font-bold text-fg flex items-center justify-between">
            <span>
              {upstream.name.toLowerCase().includes("copilot")
                ? "Add GitHub Copilot Account (Token)"
                : "Add New Connection Key"}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsAddingConnection(false)}
              className="h-auto p-0 text-xs text-fg-subtle hover:bg-transparent hover:text-fg-muted"
            >
              Cancel
            </Button>
          </div>

          {addingConnError && (
            <div className="text-[11px] text-danger-fg bg-danger-bg p-1.5 rounded">
              {addingConnError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Input
              type="text"
              placeholder={
                upstream.name.toLowerCase().includes("copilot")
                  ? "GitHub Username (e.g. @octocat)"
                  : "Key Label (e.g. Backup Key)"
              }
              value={newConnName}
              onChange={(e) => setNewConnName(e.target.value)}
            />
            <Input
              type="password"
              required
              placeholder={
                upstream.name.toLowerCase().includes("copilot")
                  ? "GitHub User Token (ghu_...)"
                  : "API Key (sk-...)"
              }
              value={newConnKey}
              onChange={(e) => setNewConnKey(e.target.value)}
              className="font-mono"
            />
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center space-x-1.5 text-xs text-fg-subtle cursor-pointer">
              <input
                type="checkbox"
                checked={newConnActive}
                onChange={(e) => setNewConnActive(e.target.checked)}
                className="rounded"
              />
              <span>Active immediately</span>
            </label>
            <Button type="submit" variant="primary" size="sm">
              {upstream.name.toLowerCase().includes("copilot") ? "Save Account" : "Save Key"}
            </Button>
          </div>
        </form>
      )}

      {/* Multi-Key Selection Toolbar */}
      {connectionsList.length > 0 && (
        <div className="flex items-center justify-between px-3 py-2 bg-surface-2 rounded-xl border border-line text-xs mt-2">
          <div className="flex items-center space-x-2.5">
            <label className="flex items-center space-x-2 cursor-pointer font-medium text-fg-muted select-none">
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
                className="rounded border-line text-brand-400 focus:ring-ring cursor-pointer"
              />
              <span>Select All</span>
            </label>
            {selectedConnKeyIds.size > 0 && (
              <Badge tone="brand" className="text-[11px] font-bold">
                {selectedConnKeyIds.size} of {connectionsList.length} selected
              </Badge>
            )}
          </div>

          <div className="flex items-center space-x-2">
            {selectedConnKeyIds.size > 0 ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onDeleteSelected}
                disabled={deletingBatch}
                loading={deletingBatch}
                className="gap-1.5 border-danger-border bg-danger-bg font-bold text-danger-fg hover:bg-danger-bg"
                title="Delete all selected keys in one go"
              >
                {!deletingBatch && <Trash2 className="w-3.5 h-3.5" />}
                <span>Delete Selected ({selectedConnKeyIds.size})</span>
              </Button>
            ) : (
              <span className="text-[11px] text-fg-subtle">
                {connectionsList.length} connection{connectionsList.length > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Connections Cards List */}
      <div className="flex-1 overflow-y-auto min-h-[220px] max-h-[380px] border border-line rounded-xl p-2.5 space-y-2 mt-2">
        {loadingConnections ? (
          <div className="py-12 text-center text-xs text-fg-subtle flex items-center justify-center space-x-2">
            <Loader2 className="w-4 h-4 animate-spin text-brand-400" />
            <span>Loading connections...</span>
          </div>
        ) : connectionsList.length === 0 ? (
          <EmptyState
            icon={<KeyRound className="w-7 h-7" />}
            title="No credentials configured yet."
            description="Connect your account via OAuth or add a token/key above to activate this provider."
          />
        ) : (
          connectionsList.map((conn, idx) => {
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
              <Card
                key={conn.id}
                className={`p-3 rounded-xl border transition-all ${conn.isActive ? "skeuo-card-subtle border-line bg-surface-2 shadow-xs" : "bg-surface-2 border-dashed border-line opacity-60 shadow-none"}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center space-x-2.5 min-w-0 flex-1">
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
                      className="rounded border-line text-brand-400 focus:ring-ring cursor-pointer shrink-0"
                    />
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border shadow-xs ${isCop ? "bg-surface-3 text-fg border-line" : isAnti ? "bg-brand-subtle text-brand-300 border-brand-500" : isCdx ? "bg-success-solid text-success-fg border-success-border" : "bg-surface-3 text-fg border-line"}`}
                    >
                      {isCop ? (
                        <GithubIcon className="w-4 h-4" />
                      ) : isAnti ? (
                        <Rocket className="w-4 h-4 text-brand-300" />
                      ) : isCdx ? (
                        <OpenAIIcon className="w-4 h-4 text-success-fg" />
                      ) : (
                        <KeyRound className="w-4 h-4" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      {editingKeyId === conn.id ? (
                        <div className="flex items-center space-x-1.5 py-0.5">
                          <Input
                            type="text"
                            value={editingKeyName}
                            onChange={(e) => setEditingKeyName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") onSaveRenameKey(conn.id);
                              if (e.key === "Escape") setEditingKeyId(null);
                            }}
                            className="h-auto border-brand-500 bg-surface-3 py-0.5 font-bold text-xs"
                          />
                          <IconButton
                            label="Save Name"
                            icon={<Check className="w-3.5 h-3.5" />}
                            variant="ghost"
                            size="sm"
                            onClick={() => onSaveRenameKey(conn.id)}
                            className="text-success-fg hover:bg-success-bg"
                          />
                          <IconButton
                            label="Cancel"
                            icon={<X className="w-3.5 h-3.5" />}
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditingKeyId(null)}
                            className="text-fg-subtle hover:text-fg-muted"
                          />
                        </div>
                      ) : (
                        <div className="flex items-center space-x-1.5">
                          <span className="font-bold text-xs text-fg truncate">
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
                            icon={<Edit3 className="w-3 h-3" />}
                            variant="ghost"
                            size="sm"
                            onClick={() => onStartRenameKey(conn.id, conn.name || "")}
                            className="h-auto w-auto p-0.5 text-fg-subtle opacity-70 hover:text-fg hover:opacity-100"
                          />
                          <Badge
                            tone={conn.isActive ? "success" : "neutral"}
                            className="font-semibold"
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${conn.isActive ? "bg-success-solid animate-pulse" : "bg-surface-4"}`}
                            />
                            {conn.isActive ? "active" : "disabled"}
                          </Badge>
                        </div>
                      )}

                      <div className="flex items-center space-x-2 mt-0.5 text-[11px] text-fg-subtle font-mono">
                        <span className="text-[10px] text-fg-subtle">
                          {isAcc ? `Account #${idx + 1}` : `API Key #${idx + 1}`}
                        </span>
                        <span>•</span>
                        <span className="select-all">
                          {revealedKeyIds[conn.id] && conn.key
                            ? conn.key
                            : conn.maskedKey ||
                              (conn.key
                                ? `${conn.key.slice(0, 6)}••••••••${conn.key.slice(-4)}`
                                : "••••••••••••")}
                        </span>
                        {conn.key && (
                          <IconButton
                            label={revealedKeyIds[conn.id] ? "Hide Secret" : "Reveal Secret"}
                            icon={
                              revealedKeyIds[conn.id] ? (
                                <EyeOff className="w-3 h-3" />
                              ) : (
                                <Eye className="w-3 h-3" />
                              )
                            }
                            variant="ghost"
                            size="sm"
                            onClick={() => onToggleRevealKey(conn.id)}
                            className="h-auto w-auto p-0.5 text-fg-subtle hover:text-fg"
                          />
                        )}
                        {conn.key && (
                          <IconButton
                            label="Copy Token"
                            icon={
                              copiedKeyId === conn.id ? (
                                <Check className="w-3 h-3 text-success-fg" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )
                            }
                            variant="ghost"
                            size="sm"
                            onClick={() => onCopyKey(conn.id, conn.key!)}
                            className="h-auto w-auto p-0.5 text-fg-subtle hover:text-fg"
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 shrink-0">
                    {testInfo && !testInfo.testing && (
                      <span title={testInfo.error}>
                        <Badge
                          tone={testInfo.success ? "success" : "danger"}
                          className="gap-1 font-semibold"
                        >
                          {testInfo.success ? (
                            <>
                              <CheckCircle2 className="w-3 h-3 text-success-fg" />
                              <span>{testInfo.latencyMs}ms</span>
                            </>
                          ) : (
                            <>
                              <XCircle className="w-3 h-3 text-danger-fg" />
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
                      className="gap-1 text-[11px] font-medium"
                      title="Test this single connection"
                    >
                      <Wifi
                        className={`w-3 h-3 ${testInfo?.testing ? "animate-pulse text-brand-400" : ""}`}
                      />
                      <span>{testInfo?.testing ? "Testing..." : "Test"}</span>
                    </Button>

                    <IconButton
                      label="Delete this key"
                      icon={<Trash2 className="w-3.5 h-3.5" />}
                      variant="ghost"
                      size="sm"
                      onClick={() => onDeleteKey(conn.id, conn.name)}
                      className="text-fg-subtle hover:text-danger-fg hover:bg-danger-bg"
                    />

                    <Toggle
                      checked={conn.isActive}
                      onChange={() => onToggleKey(conn.id, conn.isActive)}
                      label={conn.isActive ? "Disable this account" : "Enable this account"}
                    />
                  </div>
                </div>
              </Card>
            );
          })
        )}
      </div>

      {/* Footer with Delete Provider and Done */}
      <div className="mt-4 pt-3 border-t border-line flex items-center justify-between text-xs">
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
          className="gap-1 font-semibold text-danger-fg hover:bg-danger-bg border-danger-border"
          title="Delete this entire upstream provider"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Delete Provider</span>
        </Button>
        <div className="flex items-center space-x-3">
          <span className="text-fg-subtle text-[11px]">
            {connectionsList.filter((k) => k.isActive).length} active connections
          </span>
          <Button type="button" variant="primary" onClick={onClose} className="font-semibold">
            Done
          </Button>
        </div>
      </div>
    </Modal>
  );
};
