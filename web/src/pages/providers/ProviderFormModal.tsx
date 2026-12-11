import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Rocket,
  Trash2,
  UploadCloud,
  Wifi,
  XCircle,
} from "lucide-react";
import type React from "react";
import {
  Badge,
  Button,
  Field,
  IconButton,
  Input,
  Select,
  Textarea,
  Toggle,
} from "../../components/ui";
import { useConfirm } from "../../components/ui/ConfirmDialog";
import { Modal } from "../../components/ui/Modal";
import type { UpstreamKeyItem } from "../../lib/api";
import { GithubIcon, GoogleIcon, OpenAIIcon } from "./icons";
import type { FormKeyEntry, ProviderPreset } from "./presets";

export interface CheckStatus {
  success: boolean;
  latencyMs?: number;
  error?: string;
}

interface ProviderFormModalProps {
  activePreset: ProviderPreset | null;
  editingUpstream: UpstreamKeyItem | null;
  isAccountMode: boolean;
  provider: "openai" | "anthropic";
  isCurrentAntigravityPreset: boolean;
  isCurrentCodexPreset: boolean;
  isCurrentCopilotPreset: boolean;
  modalError: string;
  alias: string;
  setAlias: (value: string) => void;
  prefix: string;
  setPrefix: (value: string) => void;
  apiType: string;
  setApiType: (value: string) => void;
  baseUrl: string;
  setBaseUrl: (value: string) => void;
  formKeys: FormKeyEntry[];
  roundRobin: boolean;
  setRoundRobin: (value: boolean) => void;
  isBulkPasteOpen: boolean;
  setIsBulkPasteOpen: (value: boolean) => void;
  bulkPasteText: string;
  setBulkPasteText: (value: string) => void;
  checkingConnection: boolean;
  checkStatus: CheckStatus | null;
  saving: boolean;
  onSave: (e: React.FormEvent) => void;
  onKeyNameChange: (index: number, value: string) => void;
  onKeyValChange: (index: number, value: string) => void;
  onToggleKeyActive: (index: number) => void;
  onToggleShowSecret: (index: number) => void;
  onRemoveKey: (index: number) => void;
  onAddKey: () => void;
  onBulkPasteIntoForm: () => void;
  onCheckConnection: () => Promise<void> | void;
  onStartAntigravityOAuth: () => void;
  onStartCodexOAuth: () => void;
  onStartCopilotOAuth: () => void;
  onDeleteProvider: (id: string) => void;
  onClose: () => void;
}

export const ProviderFormModal: React.FC<ProviderFormModalProps> = ({
  activePreset,
  editingUpstream,
  isAccountMode,
  provider,
  isCurrentAntigravityPreset,
  isCurrentCodexPreset,
  isCurrentCopilotPreset,
  modalError,
  alias,
  setAlias,
  prefix,
  setPrefix,
  apiType,
  setApiType,
  baseUrl,
  setBaseUrl,
  formKeys,
  roundRobin,
  setRoundRobin,
  isBulkPasteOpen,
  setIsBulkPasteOpen,
  bulkPasteText,
  setBulkPasteText,
  checkingConnection,
  checkStatus,
  saving,
  onSave,
  onKeyNameChange,
  onKeyValChange,
  onToggleKeyActive,
  onToggleShowSecret,
  onRemoveKey,
  onAddKey,
  onBulkPasteIntoForm,
  onCheckConnection,
  onStartAntigravityOAuth,
  onStartCodexOAuth,
  onStartCopilotOAuth,
  onDeleteProvider,
  onClose,
}) => {
  const confirmDialog = useConfirm();

  const modalTitle = activePreset
    ? editingUpstream
      ? `Edit ${activePreset.name}`
      : `Setup ${activePreset.name}`
    : isAccountMode
      ? isCurrentAntigravityPreset
        ? editingUpstream
          ? "Edit Antigravity"
          : "Setup Antigravity"
        : isCurrentCodexPreset
          ? editingUpstream
            ? "Edit OpenAI Codex"
            : "Setup OpenAI Codex"
          : isCurrentCopilotPreset
            ? editingUpstream
              ? "Edit GitHub Copilot"
              : "Setup GitHub Copilot"
            : "Setup OAuth Provider"
      : editingUpstream
        ? `Edit ${editingUpstream.name || `${provider === "openai" ? "OpenAI" : "Anthropic"} Compatible`}`
        : `Add ${provider === "openai" ? "OpenAI" : "Anthropic"} Compatible`;

  const poolLabel = isAccountMode
    ? isCurrentAntigravityPreset
      ? `Antigravity Google account pool (${formKeys.length} accounts) *`
      : isCurrentCodexPreset
        ? `OpenAI Codex account pool (${formKeys.length} accounts) *`
        : `GitHub Copilot account pool (${formKeys.length} accounts) *`
    : `API key pool (${formKeys.length} keys) *`;

  return (
    <Modal
      open={true}
      onClose={onClose}
      title={modalTitle}
      maxWidth="max-w-lg"
      className="max-h-[92vh]"
    >
      {isAccountMode && (
        <div className="mb-4 space-y-2 rounded-card border border-line bg-surface-2 p-3 text-meta">
          {isCurrentAntigravityPreset ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-fg">
                  <Rocket className="h-4 w-4 shrink-0 text-fg-subtle" />
                  <span>Antigravity</span>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => onStartAntigravityOAuth()}
                  className="gap-1.5"
                >
                  <GoogleIcon className="h-3.5 w-3.5" />
                  <span>Login via Google</span>
                </Button>
              </div>
              <p className="text-micro leading-relaxed text-fg-subtle">
                Connect Google accounts via Cloud Code OAuth. Store multiple accounts below and
                Neko-Router rotates requests across active accounts.
              </p>
              <div className="space-y-1 rounded-control border border-line-subtle bg-canvas p-2.5 text-micro text-fg-subtle">
                <div className="font-medium text-fg-muted">How to connect</div>
                <div>
                  1. Click <strong className="text-fg">Login via Google</strong> to open the
                  official consent screen.
                </div>
                <div>
                  2. After approval, paste the redirected callback URL or authorization code into
                  the prompt.
                </div>
                <div>
                  3. You can also paste an existing Google access token (<code>ya29...</code>)
                  below.
                </div>
              </div>
            </>
          ) : isCurrentCodexPreset ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-fg">
                  <OpenAIIcon className="h-4 w-4 shrink-0 text-fg-subtle" />
                  <span>OpenAI Codex</span>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => onStartCodexOAuth()}
                  className="gap-1.5"
                >
                  <OpenAIIcon className="h-3.5 w-3.5" />
                  <span>Login via OpenAI</span>
                </Button>
              </div>
              <p className="text-micro leading-relaxed text-fg-subtle">
                Connect OpenAI accounts via Codex CLI OAuth. Store multiple ChatGPT accounts below
                and Neko-Router rotates requests across active accounts.
              </p>
              <div className="space-y-1 rounded-control border border-line-subtle bg-canvas p-2.5 text-micro text-fg-subtle">
                <div className="font-medium text-fg-muted">How to connect</div>
                <div>
                  1. Click <strong className="text-fg">Login via OpenAI</strong> to open the
                  official OpenAI login screen.
                </div>
                <div>
                  2. Sign in and approve. The local callback on port 1455 will catch and link the
                  account.
                </div>
                <div>
                  3. You can also paste a ChatGPT access token (<code>eyJ...</code>) or the callback
                  URL below.
                </div>
              </div>
            </>
          ) : isCurrentCopilotPreset ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-fg">
                  <GithubIcon className="h-4 w-4 shrink-0 text-fg-subtle" />
                  <span>GitHub Copilot</span>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onStartCopilotOAuth()}
                  className="gap-1.5"
                >
                  <GithubIcon className="h-3.5 w-3.5" />
                  <span>Login via GitHub</span>
                </Button>
              </div>
              <p className="text-micro leading-relaxed text-fg-subtle">
                Connect GitHub accounts via device code OAuth. Store multiple Copilot accounts below
                and Neko-Router rotates requests across active accounts.
              </p>
              <div className="space-y-1 rounded-control border border-line-subtle bg-canvas p-2.5 text-micro text-fg-subtle">
                <div className="font-medium text-fg-muted">How to connect</div>
                <div>
                  1. Click <strong className="text-fg">Login via GitHub</strong> to obtain a
                  verification code.
                </div>
                <div>
                  2. Enter the code at{" "}
                  <a
                    href="https://github.com/login/device"
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-brand-300 underline"
                  >
                    github.com/login/device
                  </a>{" "}
                  and approve.
                </div>
                <div>
                  3. The account is added automatically. You can also paste an existing{" "}
                  <code>ghu_...</code> token.
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {modalError && (
        <div className="mb-4 rounded-control border border-danger-border bg-danger-bg px-2.5 py-2 text-micro text-danger-fg">
          {modalError}
        </div>
      )}

      <form onSubmit={onSave} className="space-y-3.5 text-meta">
        {activePreset && !isAccountMode ? (
          <div className="flex items-center justify-between gap-2 rounded-card border border-line bg-surface-2 p-3.5 text-meta">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-control border border-line bg-surface-1">
                <img
                  src="https://bandelbanget.xyz/favicon.ico"
                  alt={activePreset.name}
                  className="h-4 w-4 rounded object-contain"
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-body-sm font-semibold text-fg">
                  <span className="truncate">{activePreset.name}</span>
                  <Badge tone="neutral" className="shrink-0">
                    {activePreset.badge || "Template Provider"}
                  </Badge>
                </div>
                <div className="mt-0.5 truncate font-mono text-micro text-fg-subtle">{baseUrl}</div>
              </div>
            </div>
            <Badge tone="neutral" className="shrink-0">
              Template preconfigured
            </Badge>
          </div>
        ) : !isAccountMode ? (
          <>
            <Field
              label="Name *"
              htmlFor="provider-form-name"
              hint="Required. A friendly label for this node."
            >
              <Input
                id="provider-form-name"
                type="text"
                required
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
                placeholder={
                  provider === "openai" ? "OpenAI Compatible (Prod)" : "Anthropic Compatible"
                }
              />
            </Field>

            <Field
              label="Prefix (optional)"
              htmlFor="provider-form-prefix"
              hint="Used as the provider prefix for model IDs (e.g. codex/gpt-5.4)."
            >
              <Input
                id="provider-form-prefix"
                type="text"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                placeholder="e.g. oc-prod"
                className="font-mono"
              />
            </Field>

            <Field label="API Type" htmlFor="provider-form-api-type">
              <Select
                id="provider-form-api-type"
                value={apiType}
                onChange={(e) => setApiType(e.target.value)}
              >
                <option value="Chat Completions">Chat Completions</option>
                <option value="Anthropic Messages">Messages API</option>
                <option value="Completions">Completions</option>
              </Select>
            </Field>

            <Field
              label="Base URL *"
              htmlFor="provider-form-base-url"
              hint="Use the base URL (ending in /v1 for OpenAI compatible)."
            >
              <Input
                id="provider-form-base-url"
                type="url"
                required
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder={
                  provider === "openai" ? "https://api.openai.com/v1" : "https://api.anthropic.com"
                }
                className="font-mono"
              />
            </Field>
          </>
        ) : null}

        <div className="border-t border-line pt-3">
          <div className="mb-2 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className="flex items-center gap-1.5 text-body-sm font-semibold text-fg">
                {isAccountMode ? (
                  isCurrentAntigravityPreset ? (
                    <Rocket className="h-3.5 w-3.5 text-fg-subtle" />
                  ) : isCurrentCodexPreset ? (
                    <OpenAIIcon className="h-3.5 w-3.5 text-fg-subtle" />
                  ) : (
                    <GithubIcon className="h-3.5 w-3.5 text-fg-subtle" />
                  )
                ) : (
                  <KeyRound className="h-3.5 w-3.5 text-fg-subtle" />
                )}
                <span>{poolLabel}</span>
              </span>
              <p className="mt-0.5 text-micro text-fg-subtle">
                {isAccountMode
                  ? "Store multiple OAuth accounts. Requests round-robin across active accounts."
                  : "Configure keys and toggle them on or off individually."}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <span className="text-micro font-medium text-fg-subtle">Round robin</span>
              <span title="Rotate requests across active accounts or keys in this pool">
                <Toggle checked={roundRobin} onChange={setRoundRobin} label="Round robin" />
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            {formKeys.map((k, idx) => (
              <div
                key={k.id}
                className={`rounded-card border p-2.5 transition-colors ${
                  k.isActive
                    ? "border-line bg-surface-1"
                    : "border-dashed border-line bg-surface-2 opacity-60"
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <Input
                    type="text"
                    value={k.name}
                    onChange={(e) => onKeyNameChange(idx, e.target.value)}
                    placeholder={
                      isAccountMode
                        ? isCurrentAntigravityPreset
                          ? `@google-account-${idx + 1}`
                          : isCurrentCodexPreset
                            ? `@openai-account-${idx + 1}`
                            : `@github-account-${idx + 1}`
                        : `Key #${idx + 1}`
                    }
                    className="h-7 max-w-[220px] flex-1 bg-surface-2 px-2 font-medium"
                  />

                  <div className="flex shrink-0 items-center gap-1">
                    <span title={k.isActive ? "Disable account" : "Enable account"}>
                      <Toggle
                        checked={k.isActive}
                        onChange={() => onToggleKeyActive(idx)}
                        label={k.isActive ? "Disable account" : "Enable account"}
                      />
                    </span>
                    <IconButton
                      label={formKeys.length > 1 ? "Remove this key" : "Clear this key"}
                      icon={<Trash2 className="h-3.5 w-3.5" />}
                      variant="ghost"
                      size="sm"
                      onClick={() => onRemoveKey(idx)}
                      className="hover:bg-danger-bg hover:text-danger-fg"
                    />
                  </div>
                </div>

                <div className="relative">
                  <Input
                    type={k.showSecret ? "text" : "password"}
                    required
                    value={k.key}
                    onChange={(e) => onKeyValChange(idx, e.target.value)}
                    placeholder={
                      isAccountMode
                        ? isCurrentAntigravityPreset
                          ? "Paste Google token (ya29...) or login via Google above"
                          : isCurrentCodexPreset
                            ? "Paste ChatGPT access token (eyJ...) or login via OpenAI above"
                            : isCurrentCopilotPreset
                              ? "Paste GitHub token (ghu_...) or login via GitHub above"
                              : "Paste OAuth token or credential..."
                        : provider === "openai"
                          ? "sk-proj-... (or paste multiple keys)"
                          : "sk-ant-..."
                    }
                    className="pl-7 pr-8 font-mono"
                  />
                  {isAccountMode ? (
                    isCurrentAntigravityPreset ? (
                      <Rocket className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-fg-subtle" />
                    ) : isCurrentCodexPreset ? (
                      <OpenAIIcon className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-fg-subtle" />
                    ) : isCurrentCopilotPreset ? (
                      <GithubIcon className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-fg-subtle" />
                    ) : (
                      <KeyRound className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-fg-subtle" />
                    )
                  ) : (
                    <KeyRound className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-fg-subtle" />
                  )}
                  <IconButton
                    label={k.showSecret ? "Hide secret" : "Show secret"}
                    icon={
                      k.showSecret ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )
                    }
                    variant="ghost"
                    size="sm"
                    onClick={() => onToggleShowSecret(idx)}
                    className="absolute right-1.5 top-1 h-auto w-auto p-0.5"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              {isAccountMode &&
                (isCurrentAntigravityPreset ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onStartAntigravityOAuth()}
                    className="gap-1"
                  >
                    <GoogleIcon className="h-3 w-3" />
                    <span>Login via Google</span>
                  </Button>
                ) : isCurrentCodexPreset ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onStartCodexOAuth()}
                    className="gap-1"
                  >
                    <OpenAIIcon className="h-3 w-3" />
                    <span>Login via OpenAI</span>
                  </Button>
                ) : isCurrentCopilotPreset ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onStartCopilotOAuth()}
                    className="gap-1"
                  >
                    <GithubIcon className="h-3 w-3" />
                    <span>Login via GitHub</span>
                  </Button>
                ) : null)}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onAddKey}
                className="h-auto gap-1 p-0 text-fg-muted hover:bg-transparent hover:text-fg"
              >
                <Plus className="h-3 w-3" />
                <span>{isAccountMode ? "Add manual token row" : "Add key row"}</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsBulkPasteOpen(!isBulkPasteOpen)}
                className="h-auto gap-1 p-0 text-fg-subtle hover:bg-transparent hover:text-fg"
              >
                <UploadCloud className="h-3 w-3" />
                <span>{isAccountMode ? "Bulk paste accounts" : "Bulk paste keys"}</span>
              </Button>
            </div>
            <span className="text-micro italic text-fg-subtle">
              {isAccountMode
                ? isCurrentAntigravityPreset
                  ? "Format: @email:ya29... or one token per line"
                  : isCurrentCodexPreset
                    ? "Format: @email:eyJ... or one token per line"
                    : "Format: @username:ghu_... or one token per line"
                : "Paste multiple keys to auto-split"}
            </span>
          </div>

          {isBulkPasteOpen && (
            <div className="mt-2.5 space-y-2 rounded-card border border-line bg-surface-2 p-3">
              <div className="flex items-center justify-between gap-2 text-body-sm font-semibold text-fg">
                <span className="flex items-center gap-1">
                  <UploadCloud className="h-3.5 w-3.5 text-fg-subtle" />
                  <span>{isAccountMode ? "Bulk paste accounts" : "Paste multiple keys"}</span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsBulkPasteOpen(false)}
                >
                  Close
                </Button>
              </div>
              <Textarea
                rows={4}
                value={bulkPasteText}
                onChange={(e) => setBulkPasteText(e.target.value)}
                placeholder={
                  isAccountMode
                    ? isCurrentAntigravityPreset
                      ? "@user1:ya29.xxxx...\n@user2:ya29.yyyy...\nor paste tokens directly, one per line..."
                      : isCurrentCodexPreset
                        ? "@account1:eyJxxxx...\n@account2:eyJyyyy...\nor paste ChatGPT tokens directly, one per line..."
                        : "@user1:ghu_xxxx...\n@user2:ghu_yyyy...\nor paste tokens directly, one per line..."
                    : "Paste keys here (one per line, comma separated, or Label: Key)..."
                }
                className="bg-canvas font-mono"
              />
              <div className="flex justify-end">
                <Button type="button" variant="primary" size="sm" onClick={onBulkPasteIntoForm}>
                  {isAccountMode ? "Add to account list" : "Append to form"}
                </Button>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-2 border-t border-line pt-3">
          <Button
            type="button"
            variant="secondary"
            onClick={onCheckConnection}
            disabled={checkingConnection}
            loading={checkingConnection}
            className="gap-1.5"
          >
            {!checkingConnection && <Wifi className="h-3.5 w-3.5 text-fg-subtle" />}
            <span>{checkingConnection ? "Checking..." : "Check connection"}</span>
          </Button>

          {checkStatus && (
            <div
              className={`flex items-center gap-2 rounded-control border px-2 py-1.5 text-micro ${
                checkStatus.success
                  ? "border-success-border bg-success-bg text-success-fg"
                  : "border-danger-border bg-danger-bg text-danger-fg"
              }`}
            >
              {checkStatus.success ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0" />
              )}
              <span className="truncate">
                {checkStatus.success
                  ? `Connection verified successfully (${checkStatus.latencyMs}ms)`
                  : checkStatus.error || "Connection check failed"}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          {editingUpstream ? (
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                const ok = await confirmDialog({
                  title: "Delete provider?",
                  message: `Are you sure you want to delete "${editingUpstream.name}"?`,
                  tone: "danger",
                  confirmLabel: "Delete",
                });
                if (ok) {
                  onDeleteProvider(editingUpstream.id);
                  onClose();
                }
              }}
              className="gap-1 border-danger-border text-danger-fg hover:bg-danger-bg"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete provider</span>
            </Button>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving..." : editingUpstream ? "Save changes" : "Create"}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
