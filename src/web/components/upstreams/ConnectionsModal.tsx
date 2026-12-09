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
import { useConfirm } from "../ui/ConfirmDialog";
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim backdrop-blur-xs p-4"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
    >
      <div
        className="w-full max-w-3xl skeuo-modal rounded-lg p-5 sm:p-6 flex flex-col max-h-[88vh] shadow-2xl rounded-2xl border border-line"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
        role="document"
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
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider shrink-0 ${isCopilotProvider ? "bg-surface-3 text-fg border border-line" : isAntigravityProvider ? "bg-brand-subtle text-brand-300 border border-brand-500" : isCodexProvider ? "bg-success-bg text-success-fg border border-success-border" : "bg-surface-4 text-fg-subtle border border-line-strong"}`}
                      >
                        {isCopilotProvider
                          ? "OAuth Device Flow"
                          : isAntigravityProvider
                            ? "Google OAuth"
                            : isCodexProvider
                              ? "ChatGPT OAuth"
                              : upstream.provider}
                      </span>
                    </div>
                    <div className="flex items-center space-x-2 text-xs text-fg-subtle mt-0.5">
                      <span className="font-medium text-fg-muted">{upstream.name}</span>
                      <span>•</span>
                      <span className="inline-flex items-center">
                        <span className="w-1.5 h-1.5 rounded-full bg-success-solid mr-1.5 animate-pulse" />
                        {connectionsList.filter((k) => k.isActive).length} of{" "}
                        {connectionsList.length}{" "}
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

                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-fg-subtle hover:text-fg hover:bg-surface-3 transition-colors cursor-pointer"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Balanced Toolbar: Pool Controls on Left, Account Actions on Right */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 py-3 border-b border-line">
                <div className="flex items-center space-x-2 shrink-0">
                  <button
                    type="button"
                    onClick={onToggleRoundRobin}
                    className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center space-x-1.5 cursor-pointer transition-all border whitespace-nowrap shadow-xs ${upstream.roundRobin !== false ? "bg-success-bg border-success-border text-success-fg hover:bg-success-bg" : "bg-surface-3 border-line text-fg-subtle"}`}
                    title="Toggle round-robin load balancing across active keys"
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>Round-Robin: {upstream.roundRobin !== false ? "ON" : "OFF"}</span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${upstream.roundRobin !== false ? "bg-success-solid shadow-xs shadow-[0_0_6px_var(--success-border)]" : "bg-surface-4"}`}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={onTestAll}
                    disabled={testingOneByOne || connectionsList.length === 0}
                    className="skeuo-btn h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center space-x-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shadow-xs"
                    title="Sequentially ping and verify every key/account in this pool"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${testingOneByOne ? "animate-spin text-brand-400" : ""}`}
                    />
                    <span>{testingOneByOne ? "Testing..." : "Test All"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenModels()}
                    className="skeuo-btn h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center space-x-1.5 cursor-pointer text-fg-muted hover:border-brand-500 whitespace-nowrap shadow-xs"
                    title="Manage models for this provider"
                  >
                    <Cpu className="w-3.5 h-3.5 text-brand-300" />
                    <span>
                      Models ({upstream.totalModelsCount || upstream.models?.length || 0})
                    </span>
                  </button>
                </div>

                <div className="flex items-center space-x-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsMassImportOpen(!isMassImportOpen);
                      setIsAddingConnection(false);
                      setMassImportError("");
                      setMassImportSuccess("");
                    }}
                    className={`skeuo-btn h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shadow-xs ${isMassImportOpen ? "border-brand-500 text-brand-400" : "text-fg-subtle"}`}
                    title="Import multiple credentials in bulk"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>Bulk Import</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingConnection(!isAddingConnection);
                      setIsMassImportOpen(false);
                    }}
                    className={`skeuo-btn h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center space-x-1.5 cursor-pointer whitespace-nowrap shadow-xs ${isAddingConnection ? "border-brand-500 text-brand-400" : "text-fg-subtle"}`}
                    title="Add account token or key manually"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isAccountProvider ? "Manual Token" : "Add Key"}</span>
                  </button>

                  {isCopilotProvider && (
                    <button
                      type="button"
                      onClick={() => onStartCopilotOAuth()}
                      className="h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center space-x-1.5 cursor-pointer bg-surface-2 text-fg hover:bg-surface-4 shadow-xs whitespace-nowrap transition-transform active:scale-95"
                      title="Connect a GitHub account via OAuth Device Flow"
                    >
                      <GithubIcon className="w-3.5 h-3.5" />
                      <span>+ Connect GitHub</span>
                    </button>
                  )}
                  {isAntigravityProvider && (
                    <button
                      type="button"
                      onClick={() => onStartAntigravityOAuth()}
                      className="h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center space-x-1.5 cursor-pointer bg-brand text-fg hover:bg-brand-hover shadow-xs whitespace-nowrap transition-transform active:scale-95"
                      title="Connect a Google account via OAuth"
                    >
                      <Rocket className="w-3.5 h-3.5" />
                      <span>+ Connect Google</span>
                    </button>
                  )}
                  {isCodexProvider && (
                    <button
                      type="button"
                      onClick={() => onStartCodexOAuth()}
                      className="h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center space-x-1.5 cursor-pointer bg-success-solid text-fg-inverse hover:bg-success-solid shadow-xs whitespace-nowrap transition-transform active:scale-95"
                      title="Connect an OpenAI account via OAuth"
                    >
                      <OpenAIIcon className="w-3.5 h-3.5" />
                      <span>+ Connect OpenAI</span>
                    </button>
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
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-subtle text-brand-300">
                  ⚡ {detectedKeysCount} keys detected
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsMassImportOpen(false)}
                className="text-fg-subtle hover:text-fg-muted text-xs cursor-pointer"
              >
                Cancel
              </button>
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
              <textarea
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
                className="w-full px-3 py-2 rounded-md bg-surface-3 border border-line text-xs font-mono text-fg focus:outline-hidden focus:ring-1 focus:ring-ring"
              />
              <p className="text-[10px] text-fg-subtle mt-1">
                Mendukung format <code>@user:ghu_token</code>, atau token langsung per baris.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
              <div>
                <label
                  htmlFor="mass-import-prefix"
                  className="text-[10px] text-fg-muted block mb-1"
                >
                  Prefix / Default Label
                </label>
                <input
                  id="mass-import-prefix"
                  type="text"
                  value={massImportPrefix}
                  onChange={(e) => setMassImportPrefix(e.target.value)}
                  placeholder={
                    upstream.name.toLowerCase().includes("copilot")
                      ? "@github-user"
                      : "e.g. API Key"
                  }
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-line text-xs text-fg"
                />
              </div>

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
              <button
                type="submit"
                disabled={massImportLoading || detectedKeysCount === 0}
                className="skeuo-btn-primary px-4 py-1.5 rounded-md text-xs font-semibold inline-flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
              >
                {massImportLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Importing...</span>
                  </>
                ) : (
                  <>
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>
                      Import {detectedKeysCount}{" "}
                      {upstream.name.toLowerCase().includes("copilot") ? "Accounts" : "Keys"}
                    </span>
                  </>
                )}
              </button>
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
              <button
                type="button"
                onClick={() => setIsAddingConnection(false)}
                className="text-fg-subtle hover:text-fg-muted text-xs cursor-pointer"
              >
                Cancel
              </button>
            </div>

            {addingConnError && (
              <div className="text-[11px] text-danger-fg bg-danger-bg p-1.5 rounded">
                {addingConnError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                placeholder={
                  upstream.name.toLowerCase().includes("copilot")
                    ? "GitHub Username (e.g. @octocat)"
                    : "Key Label (e.g. Backup Key)"
                }
                value={newConnName}
                onChange={(e) => setNewConnName(e.target.value)}
                className="px-2.5 py-1.5 rounded bg-surface-3 border border-line text-xs text-fg"
              />
              <input
                type="password"
                required
                placeholder={
                  upstream.name.toLowerCase().includes("copilot")
                    ? "GitHub User Token (ghu_...)"
                    : "API Key (sk-...)"
                }
                value={newConnKey}
                onChange={(e) => setNewConnKey(e.target.value)}
                className="px-2.5 py-1.5 rounded bg-surface-3 border border-line text-xs font-mono text-fg"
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
              <button
                type="submit"
                className="skeuo-btn-primary px-3 py-1 rounded text-xs font-medium cursor-pointer"
              >
                {upstream.name.toLowerCase().includes("copilot") ? "Save Account" : "Save Key"}
              </button>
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
                <span className="text-[11px] font-bold text-brand-300 bg-brand-subtle px-2 py-0.5 rounded-full border border-brand-500">
                  {selectedConnKeyIds.size} of {connectionsList.length} selected
                </span>
              )}
            </div>

            <div className="flex items-center space-x-2">
              {selectedConnKeyIds.size > 0 ? (
                <button
                  type="button"
                  onClick={onDeleteSelected}
                  disabled={deletingBatch}
                  className="px-3 py-1 rounded-lg bg-danger-bg hover:bg-danger-bg text-danger-fg border border-danger-border text-xs font-bold flex items-center space-x-1.5 cursor-pointer transition-all shadow-xs disabled:opacity-50"
                  title="Delete all selected keys in one go"
                >
                  {deletingBatch ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>Delete Selected ({selectedConnKeyIds.size})</span>
                </button>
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
            <div className="py-12 text-center text-xs text-fg-subtle">
              <KeyRound className="w-7 h-7 mx-auto mb-2 opacity-30" />
              <p className="font-semibold text-fg-muted">No credentials configured yet.</p>
              <p className="text-[11px] text-fg-subtle mt-1">
                Connect your account via OAuth or add a token/key above to activate this provider.
              </p>
            </div>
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
                <div
                  key={conn.id}
                  className={`p-3 rounded-xl border transition-all ${conn.isActive ? "skeuo-card-subtle border-line bg-surface-2 shadow-xs" : "bg-surface-2 border-dashed border-line opacity-60"}`}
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
                            <input
                              type="text"
                              value={editingKeyName}
                              onChange={(e) => setEditingKeyName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") onSaveRenameKey(conn.id);
                                if (e.key === "Escape") setEditingKeyId(null);
                              }}
                              className="px-2 py-0.5 rounded bg-surface-3 border border-brand-500 text-xs font-bold text-fg focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => onSaveRenameKey(conn.id)}
                              className="p-1 rounded text-success-fg hover:bg-success-bg cursor-pointer"
                              title="Save Name"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingKeyId(null)}
                              className="p-1 rounded text-fg-subtle hover:text-fg-muted cursor-pointer"
                              title="Cancel"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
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
                            <button
                              type="button"
                              onClick={() => onStartRenameKey(conn.id, conn.name || "")}
                              className="p-0.5 rounded text-fg-subtle hover:text-fg cursor-pointer opacity-70 hover:opacity-100"
                              title="Rename account label"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                            <span
                              className={`inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold ${conn.isActive ? "bg-success-bg text-success-fg border border-success-border" : "bg-surface-4 text-fg-subtle border border-line-strong"}`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full mr-1 ${conn.isActive ? "bg-success-solid animate-pulse" : "bg-surface-4"}`}
                              />
                              {conn.isActive ? "active" : "disabled"}
                            </span>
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
                            <button
                              type="button"
                              onClick={() => onToggleRevealKey(conn.id)}
                              className="p-0.5 rounded text-fg-subtle hover:text-fg cursor-pointer"
                              title={revealedKeyIds[conn.id] ? "Hide Secret" : "Reveal Secret"}
                            >
                              {revealedKeyIds[conn.id] ? (
                                <EyeOff className="w-3 h-3" />
                              ) : (
                                <Eye className="w-3 h-3" />
                              )}
                            </button>
                          )}
                          {conn.key && (
                            <button
                              type="button"
                              onClick={() => onCopyKey(conn.id, conn.key!)}
                              className="p-0.5 rounded text-fg-subtle hover:text-fg cursor-pointer"
                              title="Copy Token"
                            >
                              {copiedKeyId === conn.id ? (
                                <Check className="w-3 h-3 text-success-fg" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0">
                      {testInfo && !testInfo.testing && (
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded flex items-center space-x-1 ${testInfo.success ? "bg-success-bg text-success-fg border border-success-border" : "bg-danger-bg text-danger-fg border border-danger-border"}`}
                          title={testInfo.error}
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
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => onTestKey(conn.id)}
                        disabled={testInfo?.testing}
                        className="skeuo-btn px-2.5 py-1 rounded-md text-[11px] font-medium flex items-center space-x-1 cursor-pointer"
                        title="Test this single connection"
                      >
                        <Wifi
                          className={`w-3 h-3 ${testInfo?.testing ? "animate-pulse text-brand-400" : ""}`}
                        />
                        <span>{testInfo?.testing ? "Testing..." : "Test"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteKey(conn.id, conn.name)}
                        className="p-1 rounded text-fg-subtle hover:text-danger-fg hover:bg-danger-bg cursor-pointer transition-colors"
                        title="Delete this key"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={conn.isActive}
                        onClick={() => onToggleKey(conn.id, conn.isActive)}
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${conn.isActive ? "bg-success-solid" : "bg-surface-4"}`}
                        title={conn.isActive ? "Disable this account" : "Enable this account"}
                      >
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-surface-2 shadow-md ring-0 transition duration-200 ease-in-out ${conn.isActive ? "translate-x-4" : "translate-x-0"}`}
                        />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer with Delete Provider and Done */}
        <div className="mt-4 pt-3 border-t border-line flex items-center justify-between text-xs">
          <button
            type="button"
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
            className="px-3 py-1.5 rounded-md text-xs font-semibold text-danger-fg hover:bg-danger-bg border border-danger-border cursor-pointer flex items-center space-x-1"
            title="Delete this entire upstream provider"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Provider</span>
          </button>
          <div className="flex items-center space-x-3">
            <span className="text-fg-subtle text-[11px]">
              {connectionsList.filter((k) => k.isActive).length} active connections
            </span>
            <button
              type="button"
              onClick={onClose}
              className="skeuo-btn-primary px-4 py-1.5 rounded-md font-semibold text-xs cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
