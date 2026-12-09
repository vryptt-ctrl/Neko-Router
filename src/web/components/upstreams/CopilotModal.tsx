import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
} from "lucide-react";
import type React from "react";
import { GithubIcon } from "./icons";

export interface CopilotDeviceInfo {
  device_code: string;
  user_code: string;
  verification_uri: string;
  interval: number;
  expires_in: number;
}

interface CopilotModalProps {
  deviceInfo: CopilotDeviceInfo | null;
  loading: boolean;
  checking: boolean;
  status: string;
  statusText: string;
  error: string;
  copied: boolean;
  onCopiedChange: (value: boolean) => void;
  onRetry: () => Promise<void> | void;
  onCheckNow: () => Promise<void> | void;
  onClose: () => void;
}

export const CopilotModal: React.FC<CopilotModalProps> = ({
  deviceInfo,
  loading,
  checking,
  status,
  statusText,
  error,
  copied,
  onCopiedChange,
  onRetry,
  onCheckNow,
  onClose,
}) => (
  <div
    className="fixed inset-0 z-50 bg-scrim backdrop-blur-xs flex items-center justify-center p-4"
    onClick={onClose}
    onKeyDown={(e) => {
      if (e.key === "Escape") onClose();
    }}
    role="dialog"
    aria-modal="true"
    tabIndex={-1}
  >
    <div
      className="skeuo-modal rounded-lg max-w-md w-full p-6 rounded-2xl border border-line shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
      role="document"
    >
      <div className="flex items-center justify-between pb-3 border-b border-line">
        <div className="flex items-center space-x-2.5">
          <div className="w-8 h-8 rounded-lg bg-surface-2 text-fg flex items-center justify-center border border-line shadow-xs">
            <GithubIcon className="w-4 h-4 text-fg" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-fg flex items-center space-x-1.5">
              <span>Connect GitHub Copilot</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded bg-surface-3 text-fg-muted font-semibold border border-line">
                OAuth 2.0
              </span>
            </h3>
            <p className="text-[11px] text-fg-subtle">Device Code Authorization Flow</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-3 h-3 rounded-full skeuo-btn-danger transition-colors inline-block cursor-pointer"
          title="Close"
        />
      </div>

      {loading ? (
        <div className="py-10 text-center space-y-3">
          <Loader2 className="w-8 h-8 mx-auto animate-spin text-fg-muted" />
          <p className="text-xs text-fg-subtle">{statusText || "Connecting to GitHub..."}</p>
        </div>
      ) : error ? (
        <div className="p-4 rounded-xl bg-danger-bg border border-danger-border text-danger-fg text-xs space-y-3 text-center">
          <AlertCircle className="w-6 h-6 mx-auto text-danger-fg" />
          <p className="font-semibold">{error}</p>
          <div className="flex items-center justify-center space-x-2 pt-1">
            <button
              type="button"
              onClick={() => onRetry()}
              className="skeuo-btn px-4 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-md text-xs text-fg-subtle hover:text-fg cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : deviceInfo ? (
        <div className="space-y-4">
          {/* Step 1: User Code */}
          <div className="p-4 rounded-xl bg-surface-2 border border-line text-center space-y-2">
            <span className="text-[10px] uppercase font-bold tracking-wider text-fg-subtle block">
              Step 1: Copy Verification Code
            </span>
            <div className="text-2xl font-mono font-extrabold tracking-widest text-fg select-all">
              {deviceInfo.user_code}
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(deviceInfo.user_code);
                  onCopiedChange(true);
                  setTimeout(() => onCopiedChange(false), 3000);
                } catch (_e) {}
              }}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center space-x-1.5 cursor-pointer transition-colors shadow-xs ${copied ? "bg-success-solid text-fg-inverse" : "bg-surface-3 text-fg hover:bg-surface-4 border border-line"}`}
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Code Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Code</span>
                </>
              )}
            </button>
          </div>

          {/* Step 2: Open GitHub link */}
          <div className="space-y-2">
            <span className="text-[10px] uppercase font-bold tracking-wider text-fg-subtle block text-center">
              Step 2: Enter Code on GitHub
            </span>
            <a
              href={deviceInfo.verification_uri || "https://github.com/login/device"}
              target="_blank"
              rel="noreferrer"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(deviceInfo.user_code);
                  onCopiedChange(true);
                } catch (_e) {}
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-surface-2 text-fg hover:bg-surface-3 font-bold text-xs flex items-center justify-center space-x-2 shadow-sm cursor-pointer transition-all"
            >
              <GithubIcon className="w-4 h-4" />
              <span>Open github.com/login/device</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-70" />
            </a>
          </div>

          {/* Step 3: Polling Status & Manual Check */}
          <div className="pt-2 border-t border-line space-y-2.5 text-center">
            {status === "polling" && (
              <div className="space-y-2">
                <div className="flex items-center justify-center space-x-2 text-xs text-fg-subtle">
                  <span className="w-2 h-2 rounded-full bg-success-solid animate-ping" />
                  <span className="text-[11px]">{statusText}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onCheckNow()}
                  disabled={checking}
                  className="skeuo-btn px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center space-x-1.5 cursor-pointer disabled:opacity-50 shadow-xs"
                  title="Click to check right away if you just approved on GitHub"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${checking ? "animate-spin text-success-fg" : ""}`}
                  />
                  <span>{checking ? "Checking authorization..." : "Check Authorization Now"}</span>
                </button>
              </div>
            )}
            {status === "success" && (
              <div className="flex items-center justify-center space-x-2 text-xs text-success-fg font-bold animate-in fade-in py-1">
                <CheckCircle2 className="w-4.5 h-4.5 text-success-fg" />
                <span>{statusText}</span>
              </div>
            )}
          </div>
        </div>
      ) : null}

      <div className="flex justify-end pt-2">
        <button
          type="button"
          onClick={onClose}
          className="skeuo-btn px-4 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
        >
          Close
        </button>
      </div>
    </div>
  </div>
);
