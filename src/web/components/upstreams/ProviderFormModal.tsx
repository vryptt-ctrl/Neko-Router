import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  Rocket,
  ToggleLeft,
  ToggleRight,
  Trash2,
  UploadCloud,
  Wifi,
  XCircle,
} from "lucide-react";
import type React from "react";
import type { UpstreamKeyItem } from "../../lib/api";
import { useConfirm } from "../ui/ConfirmDialog";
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
        className="w-full max-w-lg skeuo-modal rounded-lg p-6 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
        role="document"
      >
        {/* Window Top Controls style matching 9Router */}
        <div className="flex items-center space-x-3 mb-4 pb-2 border-b border-line">
          <div className="flex items-center space-x-1.5">
            <button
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
                  <button
                    type="button"
                    onClick={() => onStartAntigravityOAuth()}
                    className="px-2.5 py-1 rounded bg-brand hover:bg-brand-hover text-fg font-semibold text-[11px] inline-flex items-center space-x-1.5 cursor-pointer shadow-xs"
                  >
                    <GoogleIcon className="w-3.5 h-3.5" />
                    <span>+ Login via Google</span>
                  </button>
                </div>
                <p className="text-[11px] text-fg-subtle leading-relaxed">
                  Connect your Google accounts via Cloud Code OAuth. Store multiple accounts below
                  and Neko-Router will automatically rotate requests using Round-Robin across active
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
                  <button
                    type="button"
                    onClick={() => onStartCodexOAuth()}
                    className="px-2.5 py-1 rounded bg-success-solid hover:bg-success-solid text-fg-inverse font-semibold text-[11px] inline-flex items-center space-x-1.5 cursor-pointer shadow-xs"
                  >
                    <OpenAIIcon className="w-3.5 h-3.5 text-fg" />
                    <span>+ Login via OpenAI</span>
                  </button>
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
                    3. You can also manually paste existing ChatGPT access tokens (
                    <code>eyJ...</code>) or the callback URL into the prompt below.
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
                  <button
                    type="button"
                    onClick={() => onStartCopilotOAuth()}
                    className="px-2.5 py-1 rounded bg-surface-2 text-fg hover:bg-surface-3 font-semibold text-[11px] inline-flex items-center space-x-1.5 cursor-pointer shadow-xs"
                  >
                    <GithubIcon className="w-3.5 h-3.5 text-fg" />
                    <span>+ Login via GitHub</span>
                  </button>
                </div>
                <p className="text-[11px] text-fg-subtle leading-relaxed">
                  Connect your GitHub account via Device Code OAuth. Store multiple GitHub Copilot
                  accounts below and Neko-Router will automatically rotate requests using
                  Round-Robin across active accounts.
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
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-brand-subtle text-brand-300 font-semibold border border-brand-500">
                      {activePreset.badge || "Template Provider"}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-fg-subtle mt-0.5">{baseUrl}</div>
                </div>
              </div>
              <span className="text-[10px] text-success-fg font-semibold px-2 py-0.5 rounded bg-success-bg border border-success-border">
                Template Preconfigured
              </span>
            </div>
          ) : !isAccountMode ? (
            <>
              {/* Name */}
              <div>
                <label
                  htmlFor="provider-form-name"
                  className="block font-medium text-fg-muted mb-1"
                >
                  Name *
                </label>
                <input
                  id="provider-form-name"
                  type="text"
                  required
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                  placeholder={
                    provider === "openai" ? "OpenAI Compatible (Prod)" : "Anthropic Compatible"
                  }
                  className="w-full px-3 py-2 rounded-md skeuo-inset text-fg focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <p className="mt-1 text-[10px] text-fg-subtle">
                  Required. A friendly label for this node.
                </p>
              </div>

              {/* Prefix */}
              <div>
                <label
                  htmlFor="provider-form-prefix"
                  className="block font-medium text-fg-muted mb-1"
                >
                  Prefix (optional)
                </label>
                <input
                  id="provider-form-prefix"
                  type="text"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  placeholder="e.g. oc-prod"
                  className="w-full px-3 py-2 rounded-md skeuo-inset font-mono text-fg focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <p className="mt-1 text-[10px] text-fg-subtle">
                  Optional. Used as the provider prefix for model IDs (e.g. codex/gpt-5.4).
                </p>
              </div>

              {/* API Type */}
              <div>
                <label
                  htmlFor="provider-form-api-type"
                  className="block font-medium text-fg-muted mb-1"
                >
                  API Type
                </label>
                <select
                  id="provider-form-api-type"
                  value={apiType}
                  onChange={(e) => setApiType(e.target.value)}
                  className="w-full px-3 py-2 rounded-md skeuo-inset text-fg focus:outline-none focus:ring-1 focus:ring-ring cursor-pointer"
                >
                  <option value="Chat Completions">Chat Completions</option>
                  <option value="Anthropic Messages">Messages API</option>
                  <option value="Completions">Completions</option>
                </select>
              </div>

              {/* Base URL */}
              <div>
                <label
                  htmlFor="provider-form-base-url"
                  className="block font-medium text-fg-muted mb-1"
                >
                  Base URL *
                </label>
                <input
                  id="provider-form-base-url"
                  type="url"
                  required
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder={
                    provider === "openai"
                      ? "https://api.openai.com/v1"
                      : "https://api.anthropic.com"
                  }
                  className="w-full px-3 py-2 rounded-md skeuo-inset font-mono text-fg focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <p className="mt-1 text-[10px] text-fg-subtle">
                  Use the base URL (ending in /v1 for OpenAI compatible).
                </p>
              </div>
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
                <button
                  type="button"
                  onClick={() => setRoundRobin(!roundRobin)}
                  className="p-1 cursor-pointer"
                  title="Rotate requests across active accounts/keys in this pool"
                >
                  {roundRobin ? (
                    <ToggleRight className="w-5 h-5 text-success-fg" />
                  ) : (
                    <ToggleLeft className="w-5 h-5 text-fg-subtle" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {formKeys.map((k, idx) => (
                <div
                  key={k.id}
                  className={`p-2.5 rounded-lg border transition-all ${k.isActive ? "skeuo-card-subtle border-line" : "bg-surface-2 border-dashed border-line opacity-60"}`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <input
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
                      className="text-xs font-semibold px-2 py-0.5 rounded bg-surface-3 border border-line text-fg flex-1 max-w-[200px]"
                    />

                    <div className="flex items-center space-x-1">
                      <button
                        type="button"
                        onClick={() => onToggleKeyActive(idx)}
                        className="p-0.5 cursor-pointer"
                        title={k.isActive ? "Disable account" : "Enable account"}
                      >
                        {k.isActive ? (
                          <ToggleRight className="w-5 h-5 text-success-fg" />
                        ) : (
                          <ToggleLeft className="w-5 h-5 text-fg-subtle" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveKey(idx)}
                        className="p-1 text-fg-subtle hover:text-danger-fg cursor-pointer transition-colors"
                        title={formKeys.length > 1 ? "Remove this key" : "Clear this key"}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <input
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
                      className="w-full px-3 py-1.5 pr-8 pl-7 rounded-md skeuo-inset font-mono text-xs text-fg"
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
                    <button
                      type="button"
                      onClick={() => onToggleShowSecret(idx)}
                      className="absolute right-2 top-1.5 text-fg-subtle hover:text-fg-muted cursor-pointer"
                    >
                      {k.showSecret ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between mt-2 flex-wrap gap-2">
              <div className="flex items-center space-x-3">
                {isAccountMode &&
                  (isCurrentAntigravityPreset ? (
                    <button
                      type="button"
                      onClick={() => onStartAntigravityOAuth()}
                      className="inline-flex items-center space-x-1 text-[11px] font-semibold text-fg bg-brand px-2.5 py-0.5 rounded hover:bg-brand-hover cursor-pointer shadow-xs"
                    >
                      <GoogleIcon className="w-3 h-3" />
                      <span>+ Login via Google</span>
                    </button>
                  ) : isCurrentCodexPreset ? (
                    <button
                      type="button"
                      onClick={() => onStartCodexOAuth()}
                      className="inline-flex items-center space-x-1 text-[11px] font-semibold text-fg-inverse bg-success-solid px-2.5 py-0.5 rounded hover:bg-success-solid cursor-pointer shadow-xs"
                    >
                      <OpenAIIcon className="w-3 h-3" />
                      <span>+ Login via OpenAI</span>
                    </button>
                  ) : isCurrentCopilotPreset ? (
                    <button
                      type="button"
                      onClick={() => onStartCopilotOAuth()}
                      className="inline-flex items-center space-x-1 text-[11px] font-semibold text-fg bg-surface-3 px-2 py-0.5 rounded hover:bg-surface-4 cursor-pointer"
                    >
                      <GithubIcon className="w-3 h-3" />
                      <span>+ Login via GitHub</span>
                    </button>
                  ) : null)}
                <button
                  type="button"
                  onClick={onAddKey}
                  className="inline-flex items-center space-x-1 text-[11px] font-medium text-brand-300 hover:underline cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>{isAccountMode ? "Add Manual Token Row" : "Add Key Row"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsBulkPasteOpen(!isBulkPasteOpen)}
                  className="inline-flex items-center space-x-1 text-[11px] font-medium text-fg-subtle hover:underline cursor-pointer"
                >
                  <UploadCloud className="w-3 h-3" />
                  <span>{isAccountMode ? "Bulk Paste Multiple Accounts" : "Bulk Paste Keys"}</span>
                </button>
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
                  <button
                    type="button"
                    onClick={() => setIsBulkPasteOpen(false)}
                    className="text-fg-subtle hover:text-fg-muted text-xs cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <textarea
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
                  className="w-full px-2.5 py-1.5 rounded bg-surface-3 border border-line text-xs font-mono text-fg"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onBulkPasteIntoForm}
                    className="skeuo-btn-primary px-3 py-1 rounded text-xs font-medium cursor-pointer"
                  >
                    {isAccountMode ? "Add to Account List" : "Append to Form"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Check button & result (matching 9Router screenshot 3) */}
          <div className="pt-2">
            <button
              type="button"
              onClick={onCheckConnection}
              disabled={checkingConnection}
              className="skeuo-btn px-4 py-1.5 rounded-md text-xs font-semibold inline-flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
            >
              {checkingConnection ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-400" />
              ) : (
                <Wifi className="w-3.5 h-3.5 text-fg-subtle" />
              )}
              <span>{checkingConnection ? "Checking..." : "Check"}</span>
            </button>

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
              <button
                type="button"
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
                className="px-3 py-2 rounded-md text-xs font-semibold text-danger-fg hover:bg-danger-bg border border-danger-border cursor-pointer flex items-center space-x-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Provider</span>
              </button>
            ) : (
              <div />
            )}
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={onClose}
                className="skeuo-btn px-4 py-2 rounded-md text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="skeuo-btn-primary px-5 py-2 rounded-md text-xs font-semibold cursor-pointer"
              >
                {saving ? "Saving..." : editingUpstream ? "Save Changes" : "Create"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
