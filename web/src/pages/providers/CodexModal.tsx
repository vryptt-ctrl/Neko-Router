import { AlertCircle, Check, CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import type React from "react";
import { Badge, Button, Textarea } from "../../components/ui";
import { Modal } from "../../components/ui/Modal";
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

const STEP_LABEL = "block text-micro font-medium uppercase tracking-wider text-fg-subtle";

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
  <Modal
    open={true}
    onClose={onClose}
    title={
      <span className="flex min-w-0 items-center gap-2">
        <OpenAIIcon className="h-4 w-4 shrink-0 text-fg-subtle" />
        <span className="truncate">Connect OpenAI Codex</span>
        <Badge tone="neutral" className="shrink-0">
          OAuth PKCE
        </Badge>
      </span>
    }
    maxWidth="max-w-md"
    className="space-y-4"
  >
    <p className="-mt-2 text-meta text-fg-subtle">ChatGPT Codex CLI authorization.</p>

    {loading && status === "idle" ? (
      <div className="space-y-3 py-10 text-center">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-fg-muted" />
        <p className="text-meta text-fg-subtle">
          {statusText || "Starting local listener and generating authorization link..."}
        </p>
      </div>
    ) : error && status === "error" && !authUrl ? (
      <div className="space-y-3 rounded-card border border-danger-border bg-danger-bg p-4 text-center text-meta text-danger-fg">
        <AlertCircle className="mx-auto h-5 w-5" />
        <p className="font-medium">{error}</p>
        <Button type="button" variant="secondary" size="sm" onClick={() => onStartOAuth()}>
          Try again
        </Button>
      </div>
    ) : (
      <div className="space-y-4">
        <div className="space-y-2">
          <span className={STEP_LABEL}>Step 1: Sign in and authorize with OpenAI</span>
          <a
            href={authUrl}
            target="_blank"
            rel="noreferrer"
            className="flex h-8 w-full cursor-pointer items-center justify-center gap-2 rounded-control border border-brand-700 bg-brand px-3 text-body-sm font-medium text-white transition-colors hover:bg-brand-hover"
          >
            <OpenAIIcon className="h-4 w-4" />
            <span>Open OpenAI authorization page</span>
            <ExternalLink className="h-3.5 w-3.5 opacity-80" />
          </a>
          <div className="flex items-start gap-2 rounded-card border border-line bg-surface-1 p-2.5 text-micro text-fg-subtle">
            <span
              aria-hidden="true"
              className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-success-solid"
            />
            <div className="min-w-0">
              <p className="font-medium text-fg">Automatic callback listener active</p>
              <p className="mt-0.5 leading-relaxed">
                Listening on{" "}
                <code className="font-mono text-fg-muted">http://localhost:{localPort}</code>. Once
                approved in your browser, Neko-Router will automatically complete the connection.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <span className={STEP_LABEL}>Step 2: Manual fallback (paste URL, code, or token)</span>
          <div className="space-y-1.5">
            <Textarea
              value={code}
              onChange={(e) => {
                onCodeChange(e.target.value);
                onClearError();
              }}
              placeholder="Paste redirected callback URL (http://localhost:1455/auth/callback?code=...), code parameter, or active ChatGPT session token"
              className="h-20 font-mono"
            />
            {error && <p className="text-micro font-medium text-danger-fg">{error}</p>}
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={onExchangeCode}
            disabled={loading || !code.trim()}
            loading={loading}
            className="w-full"
          >
            {loading ? (
              <span>Verifying and exchanging...</span>
            ) : (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>Confirm and add account</span>
              </>
            )}
          </Button>
        </div>

        {status === "success" && (
          <div className="border-t border-line pt-2 text-center">
            <div className="flex items-center justify-center gap-2 text-meta font-medium text-success-fg">
              <CheckCircle2 className="h-4 w-4" />
              <span>{statusText}</span>
            </div>
          </div>
        )}
      </div>
    )}

    <div className="flex justify-end pt-2">
      <Button type="button" variant="secondary" onClick={onClose}>
        Close
      </Button>
    </div>
  </Modal>
);
