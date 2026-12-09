import { AlertCircle, Check, CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import type React from "react";
import { OpenAIIcon } from "./icons";

interface CodexModalProps {
  status: string;
  statusText: string;
  error: string;
  authUrl: string;
  localPort: number;
  loading: boolean;
  code: string;
  onCodeChange: (value: string) => void;
  onClearError: () => void;
  onExchangeCode: () => Promise<void> | void;
  onStartOAuth: () => Promise<void> | void;
  onClose: () => void;
}

export const CodexModal: React.FC<CodexModalProps> = ({
  status,
  statusText,
  error,
  authUrl,
  localPort,
  loading,
  code,
  onCodeChange,
  onClearError,
  onExchangeCode,
  onStartOAuth,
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
          <div className="w-8 h-8 rounded-lg bg-success-solid text-fg-inverse flex items-center justify-center border border-success-border shadow-xs">
            <OpenAIIcon className="w-4 h-4 text-fg" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-fg flex items-center space-x-1.5">
              <span>Connect OpenAI Codex</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded bg-success-bg text-success-fg font-semibold border border-success-border">
                OAuth PKCE
              </span>
            </h3>
            <p className="text-[11px] text-fg-subtle">ChatGPT Codex CLI Authorization</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-3 h-3 rounded-full skeuo-btn-danger transition-colors inline-block cursor-pointer"
          title="Close"
        />
      </div>

      {loading && status === "idle" ? (
        <div className="py-10 text-center space-y-3">
          <Loader2 className="w-8 h-8 mx-auto animate-spin text-success-fg" />
          <p className="text-xs text-fg-subtle">
            {statusText || "Starting local listener and generating authorization link..."}
          </p>
        </div>
      ) : error && status === "error" && !authUrl ? (
        <div className="p-4 rounded-xl bg-danger-bg border border-danger-border text-danger-fg text-xs space-y-3 text-center">
          <AlertCircle className="w-6 h-6 mx-auto text-danger-fg" />
          <p className="font-semibold">{error}</p>
          <button
            type="button"
            onClick={() => onStartOAuth()}
            className="skeuo-btn px-4 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
          >
            Try Again
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Step 1: Open OpenAI Sign-In */}
          <div className="space-y-2">
            <span className="text-[10px] uppercase font-bold tracking-wider text-fg-subtle block">
              Step 1: Sign In & Authorize with OpenAI
            </span>
            <a
              href={authUrl}
              target="_blank"
              rel="noreferrer"
              className="w-full py-2.5 px-4 rounded-xl bg-success-solid hover:bg-success-solid text-fg-inverse font-bold text-xs flex items-center justify-center space-x-2 shadow-sm cursor-pointer transition-all"
            >
              <OpenAIIcon className="w-4 h-4 text-fg" />
              <span>Open OpenAI Authorization Page</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-80" />
            </a>
            <div className="p-2.5 rounded-lg bg-surface-2 border border-line text-[11px] text-fg-subtle flex items-start space-x-2">
              <span className="w-2 h-2 rounded-full bg-success-solid animate-ping mt-1 shrink-0" />
              <div>
                <p className="font-semibold text-fg">Automatic Callback Listener Active</p>
                <p className="text-[10px] mt-0.5">
                  Listening on{" "}
                  <code className="text-success-fg font-mono">http://localhost:{localPort}</code>.
                  Once approved in your browser, Neko-Router will automatically complete the
                  connection!
                </p>
              </div>
            </div>
          </div>

          {/* Step 2: Fallback paste */}
          <div className="space-y-2">
            <span className="text-[10px] uppercase font-bold tracking-wider text-fg-subtle block">
              Step 2: Manual Fallback (Paste URL, Code, or Token)
            </span>
            <div className="space-y-1.5">
              <textarea
                value={code}
                onChange={(e) => {
                  onCodeChange(e.target.value);
                  onClearError();
                }}
                placeholder="Paste redirected callback URL (http://localhost:1455/auth/callback?code=...), code parameter, or active ChatGPT session token"
                className="w-full h-20 px-3 py-2 text-xs font-mono rounded-lg border border-line bg-surface-2 text-fg focus:outline-none focus:ring-1 focus:ring-ring"
              />
              {error && <p className="text-[11px] text-danger-fg font-medium">{error}</p>}
            </div>
            <button
              type="button"
              onClick={onExchangeCode}
              disabled={loading || !code.trim()}
              className="w-full py-2 px-4 rounded-lg bg-surface-2 text-fg hover:bg-surface-4 font-bold text-xs flex items-center justify-center space-x-2 cursor-pointer transition-all disabled:opacity-50"
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Verifying & Exchanging...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Confirm & Add Account</span>
                </>
              )}
            </button>
          </div>

          {/* Status indicator */}
          {status === "success" && (
            <div className="pt-2 border-t border-line text-center">
              <div className="flex items-center justify-center space-x-2 text-xs text-success-fg font-bold animate-in fade-in">
                <CheckCircle2 className="w-4 h-4 text-success-fg" />
                <span>{statusText}</span>
              </div>
            </div>
          )}
        </div>
      )}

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
