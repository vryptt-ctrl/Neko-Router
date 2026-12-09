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
import type { UpstreamKeyItem } from "../../lib/api";
import { Badge, Button, Field, IconButton, Input, Select, Textarea, Toggle } from "../ui";
import { useConfirm } from "../ui/ConfirmDialog";
import { Modal } from "../ui/Modal";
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
  return (
    <Modal
      open={true}
      onClose={onClose}
      ariaLabel="Provider Configuration"
      maxWidth="max-w-lg"
      className="p-6 max-h-[92vh] rounded-lg"
    >
      {/* Window Top Controls style matching 9Router */}
      <div className="flex items-center space-x-3 mb-4 pb-2 border-b border-line">
        <div className="flex items-center space-x-1.5">
          <Button
            type="button"
            onClick={onClose}
            className="w-3 h-3 rounded-full skeuo-btn-danger transition-colors inline-block cursor-pointer"
            title="Close"
          />
          <span className="w-3 h-3 rounded-full bg-warning-solid inline-block" />
          <span className="w-3 h-3 rounded-full bg-success-solid inline-block" />
        </div>
        <h3 className="text-sm font-bold text-fg">
          {activePreset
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
                : `Add ${provider === "openai" ? "OpenAI" : "Anthropic"} Compatible`}
        </h3>
      </div>

      {/* Antigravity / Codex / Copilot OAuth Mode Guide Banner */}
      {isAccountMode && (
        <div className="mb-4 p-3 rounded-lg border border-line bg-surface-2 text-fg text-xs space-y-2">
          {isCurrentAntigravityPreset ? (
            <>
              <div className="flex items-center justify-between">
                <div className="font-semibold flex items-center space-x-1.5 text-fg">
                  <Rocket className="w-4 h-4 text-brand-300 shrink-0" />
                  <span>Antigravity</span>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => onStartAntigravityOAuth()}
                  className="gap-1.5 font-semibold"
                >
                  <GoogleIcon className="w-3.5 h-3.5" />
                  <span>+ Login via Google</span>
                </Button>
              </div>
              <p className="text-[11px] text-fg-subtle leading-relaxed">
                Connect your Google accounts via Cloud Code OAuth. Store multiple accounts below and
                Neko-Router will automatically rotate requests using Round-Robin across active
                accounts.
              </p>
              <div className="text-[10px] text-fg-subtle bg-canvas p-2.5 rounded-md border border-line space-y-1">
                <div className="font-medium text-fg-muted">How to Connect:</div>
                <div>
                  1. Click <strong>+ Login via Google</strong> above to open the official Google
                  OAuth consent screen.
                </div>
                <div>
                  2. After approval, copy and paste the redirected callback URL or authorization
                  code into the prompt.
                </div>
                <div>
                  3. You can also manually paste existing active Google access tokens (
                  <code>ya29...</code>) below.
                </div>
              </div>
            </>
          ) : isCurrentCodexPreset ? (
            <>
              <div className="flex items-center justify-between">
                <div className="font-semibold flex items-center space-x-1.5 text-fg">
                  <OpenAIIcon className="w-4 h-4 text-success-fg shrink-0" />
                  <span>OpenAI Codex</span>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => onStartCodexOAuth()}
                  className="gap-1.5 bg-success-solid font-semibold text-fg-inverse hover:bg-success-solid"
                >
                  <OpenAIIcon className="w-3.5 h-3.5 text-fg" />
                  <span>+ Login via OpenAI</span>
                </Button>
              </div>
              <p className="text-[11px] text-fg-subtle leading-relaxed">
                Connect your OpenAI accounts via Codex CLI OAuth. Store multiple ChatGPT accounts
                below and Neko-Router will automatically rotate requests using Round-Robin across
                active accounts.
              </p>
              <div className="text-[10px] text-fg-subtle bg-canvas p-2.5 rounded-md border border-line space-y-1">
                <div className="font-medium text-fg-muted">How to Connect:</div>
                <div>
                  1. Click <strong>+ Login via OpenAI</strong> above to open the official OpenAI
                  OAuth login screen.
                </div>
                <div>
                  2. Sign in and approve authorization. The local callback on port 1455 will
                  automatically catch and link the account.
                </div>
                <div>
                  3. You can also manually paste existing ChatGPT access tokens (<code>eyJ...</code>
                  ) or the callback URL into the prompt below.
                </div>
              </div>
            </>
          ) : isCurrentCopilotPreset ? (
            <>
              <div className="flex items-center justify-between">
                <div className="font-semibold flex items-center space-x-1.5 text-fg">
                  <GithubIcon className="w-4 h-4 text-fg shrink-0" />
                  <span>GitHub Copilot</span>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onStartCopilotOAuth()}
                  className="gap-1.5 font-semibold"
                >
                  <GithubIcon className="w-3.5 h-3.5 text-fg" />
                  <span>+ Login via GitHub</span>
                </Button>
              </div>
              <p className="text-[11px] text-fg-subtle leading-relaxed">
                Connect your GitHub account via Device Code OAuth. Store multiple GitHub Copilot
                accounts below and Neko-Router will automatically rotate requests using Round-Robin
                across active accounts.
              </p>
              <div className="text-[10px] text-fg-subtle bg-canvas p-2.5 rounded-md border border-line space-y-1">
                <div className="font-medium text-fg-muted">How to Connect:</div>
                <div>
                  1. Click <strong>+ Login via GitHub (Device Flow)</strong> above to obtain a
                  verification code.
                </div>
                <div>
                  2. Enter the code at{" "}
                  <a
                    href="https://github.com/login/device"
                    target="_blank"
                    rel="noreferrer"
                    className="underline text-brand-300 font-medium"
                  >
                    github.com/login/device
                  </a>{" "}
                  and approve authorization.
                </div>
                <div>
                  3. The account will automatically be added to the list below. You can also
                  manually paste existing <code>ghu_...</code> tokens.
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {modalError && (
        <div className="mb-4 p-2.5 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs">
          {modalError}
        </div>
      )}

      <form onSubmit={onSave} className="space-y-3.5 text-xs">
        {activePreset && !isAccountMode ? (
          <div className="p-3.5 rounded-xl bg-surface-2 border border-line flex items-center justify-between text-xs">
            <div className="flex items-center space-x-3">
              <div
                className={`w-9 h-9 rounded-lg ${activePreset.iconBg} flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden shadow-xs`}
              >
                <img
                  src="https://bandelbanget.xyz/favicon.ico"
                  alt={activePreset.name}
                  className="w-5 h-5 rounded object-contain"
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                />
              </div>
              <div>
                <div className="font-bold text-sm text-fg flex items-center space-x-2">
                  <span>{activePreset.name}</span>
                  <Badge tone="brand">{activePreset.badge || "Template Provider"}</Badge>
                </div>
                <div className="font-mono text-[11px] text-fg-subtle mt-0.5">{baseUrl}</div>
              </div>
            </div>
            <Badge tone="success">Template Preconfigured</Badge>
          </div>
        ) : !isAccountMode ? (
          <>
            {/* Name */}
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

            {/* Prefix */}
            <Field
              label="Prefix (optional)"
              htmlFor="provider-form-prefix"
              hint="Optional. Used as the provider prefix for model IDs (e.g. codex/gpt-5.4)."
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

            {/* API Type */}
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

            {/* Base URL */}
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

        {/* Multi-Key Pool / Account Pool & Round Robin */}
        <div className="pt-2 border-t border-line">
          <div className="flex items-center justify-between mb-2">
            <div>
              <span className="font-semibold text-fg text-xs flex items-center space-x-1.5">
                {isAccountMode ? (
                  isCurrentAntigravityPreset ? (
                    <Rocket className="w-3.5 h-3.5 text-brand-300" />
                  ) : isCurrentCodexPreset ? (
                    <OpenAIIcon className="w-3.5 h-3.5 text-success-fg" />
                  ) : (
                    <GithubIcon className="w-3.5 h-3.5 text-fg-muted" />
                  )
                ) : (
                  <KeyRound className="w-3.5 h-3.5 text-brand-400" />
                )}
                <span>
                  {isAccountMode
                    ? isCurrentAntigravityPreset
                      ? `Antigravity Google Account Pool (${formKeys.length} accounts) *`
                      : isCurrentCodexPreset
                        ? `OpenAI Codex Account Pool (${formKeys.length} accounts) *`
                        : `GitHub Copilot Account Pool (${formKeys.length} accounts) *`
                    : `API Key Pool (${formKeys.length} keys) *`}
                </span>
              </span>
              <p className="text-[10px] text-fg-subtle">
                {isAccountMode
                  ? "Store multiple OAuth accounts. Neko-Router automatically round-robins requests across active accounts."
                  : "Configure keys. Toggle on/off individually."}
              </p>
            </div>

            {/* Round Robin toggle */}
            <div className="flex items-center space-x-1.5">
              <span className="text-[11px] font-medium text-fg-subtle">Round Robin</span>
              <span title="Rotate requests across active accounts/keys in this pool">
                <Toggle checked={roundRobin} onChange={setRoundRobin} label="Round Robin" />
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            {formKeys.map((k, idx) => (
              <div
                key={k.id}
                className={`p-2.5 rounded-lg border transition-all ${k.isActive ? "skeuo-card-subtle border-line" : "bg-surface-2 border-dashed border-line opacity-60"}`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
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
                    className="h-auto max-w-[200px] flex-1 bg-surface-3 px-2 py-0.5 text-xs font-semibold"
                  />

                  <div className="flex items-center space-x-1">
                    <span title={k.isActive ? "Disable account" : "Enable account"}>
                      <Toggle
                        checked={k.isActive}
                        onChange={() => onToggleKeyActive(idx)}
                        label={k.isActive ? "Disable account" : "Enable account"}
                      />
                    </span>
                    <IconButton
                      label={formKeys.length > 1 ? "Remove this key" : "Clear this key"}
                      icon={<Trash2 className="w-3.5 h-3.5" />}
                      variant="ghost"
                      size="sm"
                      onClick={() => onRemoveKey(idx)}
                      className="text-fg-subtle hover:text-danger-fg"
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
                          ? "Paste Google Token (ya29...) or login via Google above"
                          : isCurrentCodexPreset
                            ? "Paste ChatGPT Access Token (eyJ...) or login via OpenAI above"
                            : isCurrentCopilotPreset
                              ? "Paste GitHub Token (ghu_...) or login via GitHub above"
                              : "Paste OAuth Token / Credential..."
                        : provider === "openai"
                          ? "sk-proj-... (or paste multiple keys)"
                          : "sk-ant-..."
                    }
                    className="pl-7 pr-8 font-mono"
                  />
                  {isAccountMode ? (
                    isCurrentAntigravityPreset ? (
                      <Rocket className="w-3.5 h-3.5 text-brand-300 absolute left-2 top-2" />
                    ) : isCurrentCodexPreset ? (
                      <OpenAIIcon className="w-3.5 h-3.5 text-success-fg absolute left-2 top-2" />
                    ) : isCurrentCopilotPreset ? (
                      <GithubIcon className="w-3.5 h-3.5 text-fg-subtle absolute left-2 top-2" />
                    ) : (
                      <KeyRound className="w-3.5 h-3.5 text-fg-subtle absolute left-2 top-2" />
                    )
                  ) : (
                    <KeyRound className="w-3.5 h-3.5 text-fg-subtle absolute left-2 top-2" />
                  )}
                  <IconButton
                    label={k.showSecret ? "Hide secret" : "Show secret"}
                    icon={
                      k.showSecret ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )
                    }
                    variant="ghost"
                    size="sm"
                    onClick={() => onToggleShowSecret(idx)}
                    className="absolute right-2 top-1.5 h-auto w-auto p-0.5 text-fg-subtle hover:text-fg-muted"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between mt-2 flex-wrap gap-2">
            <div className="flex items-center space-x-3">
              {isAccountMode &&
                (isCurrentAntigravityPreset ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => onStartAntigravityOAuth()}
                    className="h-auto gap-1 px-2.5 py-0.5 text-[11px] font-semibold"
                  >
                    <GoogleIcon className="w-3 h-3" />
                    <span>+ Login via Google</span>
                  </Button>
                ) : isCurrentCodexPreset ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => onStartCodexOAuth()}
                    className="h-auto gap-1 bg-success-solid px-2.5 py-0.5 text-[11px] font-semibold text-fg-inverse hover:bg-success-solid"
                  >
                    <OpenAIIcon className="w-3 h-3" />
                    <span>+ Login via OpenAI</span>
                  </Button>
                ) : isCurrentCopilotPreset ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onStartCopilotOAuth()}
                    className="h-auto gap-1 px-2 py-0.5 text-[11px] font-semibold"
                  >
                    <GithubIcon className="w-3 h-3" />
                    <span>+ Login via GitHub</span>
                  </Button>
                ) : null)}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onAddKey}
                className="h-auto gap-1 p-0 text-[11px] font-medium text-brand-300 hover:bg-transparent hover:underline"
              >
                <Plus className="w-3 h-3" />
                <span>{isAccountMode ? "Add Manual Token Row" : "Add Key Row"}</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsBulkPasteOpen(!isBulkPasteOpen)}
                className="h-auto gap-1 p-0 text-[11px] font-medium text-fg-subtle hover:bg-transparent hover:underline"
              >
                <UploadCloud className="w-3 h-3" />
                <span>{isAccountMode ? "Bulk Paste Multiple Accounts" : "Bulk Paste Keys"}</span>
              </Button>
            </div>
            <span className="text-[10px] text-fg-subtle italic">
              {isAccountMode
                ? isCurrentAntigravityPreset
                  ? "Format: @email:ya29... or one token/code per line"
                  : isCurrentCodexPreset
                    ? "Format: @email:eyJ... or one token per line"
                    : "Format: @username:ghu_... or one token per line"
                : "Paste multiple keys to auto-split"}
            </span>
          </div>

          {isBulkPasteOpen && (
            <div className="mt-2.5 p-3 rounded-lg border border-line bg-surface-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-fg">
                <span className="flex items-center space-x-1">
                  <UploadCloud className="w-3.5 h-3.5 text-fg-muted" />
                  <span>
                    {isAccountMode ? "Bulk Paste Multiple Accounts" : "Paste Multiple Keys"}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsBulkPasteOpen(false)}
                  className="h-auto p-0 text-xs text-fg-subtle hover:bg-transparent hover:text-fg-muted"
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
                      ? "@user1:ya29.xxxx...\n@user2:ya29.yyyy...\nor paste tokens directly one per line..."
                      : isCurrentCodexPreset
                        ? "@account1:eyJxxxx...\n@account2:eyJyyyy...\nor paste ChatGPT tokens directly one per line..."
                        : "@user1:ghu_xxxx...\n@user2:ghu_yyyy...\nor paste tokens directly one per line..."
                    : "Paste keys here (one per line, comma separated, or Label: Key)..."
                }
                className="bg-surface-3 font-mono"
              />
              <div className="flex justify-end">
                <Button type="button" variant="primary" size="sm" onClick={onBulkPasteIntoForm}>
                  {isAccountMode ? "Add to Account List" : "Append to Form"}
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Check button & result (matching 9Router screenshot 3) */}
        <div className="pt-2">
          <Button
            type="button"
            variant="secondary"
            onClick={onCheckConnection}
            disabled={checkingConnection}
            loading={checkingConnection}
            className="gap-1.5 font-semibold"
          >
            {!checkingConnection && <Wifi className="w-3.5 h-3.5 text-fg-subtle" />}
            <span>{checkingConnection ? "Checking..." : "Check"}</span>
          </Button>

          {checkStatus && (
            <div
              className={`mt-2 p-2 rounded-md text-xs flex items-center space-x-2 ${checkStatus.success ? "bg-success-bg text-success-fg border border-success-border" : "bg-danger-bg text-danger-fg border border-danger-border"}`}
            >
              {checkStatus.success ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-success-fg" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 text-danger-fg" />
              )}
              <span className="truncate">
                {checkStatus.success
                  ? `Connection verified successfully (${checkStatus.latencyMs}ms)`
                  : checkStatus.error || "Connection check failed"}
              </span>
            </div>
          )}
        </div>

        {/* Modal Actions */}
        <div className="flex items-center justify-between pt-3 border-t border-line">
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
              className="gap-1 text-danger-fg hover:bg-danger-bg border-danger-border"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Provider</span>
            </Button>
          ) : (
            <div />
          )}
          <div className="flex items-center space-x-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving..." : editingUpstream ? "Save Changes" : "Create"}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
