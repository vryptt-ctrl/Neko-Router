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
import { Badge, Button } from "../../components/ui";
import { Modal } from "../../components/ui/Modal";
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

const STEP_LABEL = "block text-micro font-medium uppercase tracking-wider text-fg-subtle";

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
  <Modal
    open={true}
    onClose={onClose}
    title={
      <span className="flex min-w-0 items-center gap-2">
        <GithubIcon className="h-4 w-4 shrink-0 text-fg-subtle" />
        <span className="truncate">Connect GitHub Copilot</span>
        <Badge tone="neutral" className="shrink-0">
          OAuth 2.0
        </Badge>
      </span>
    }
    maxWidth="max-w-md"
    className="space-y-4"
  >
    <p className="-mt-2 text-meta text-fg-subtle">Device code authorization flow.</p>

    {loading ? (
      <div className="space-y-3 py-10 text-center">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-fg-muted" />
        <p className="text-meta text-fg-subtle">{statusText || "Connecting to GitHub..."}</p>
      </div>
    ) : error ? (
      <div className="space-y-3 rounded-card border border-danger-border bg-danger-bg p-4 text-center text-meta text-danger-fg">
        <AlertCircle className="mx-auto h-5 w-5" />
        <p className="font-medium">{error}</p>
        <div className="flex items-center justify-center gap-2 pt-1">
          <Button type="button" variant="secondary" size="sm" onClick={() => onRetry()}>
            Try again
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    ) : deviceInfo ? (
      <div className="space-y-4">
        <div className="space-y-2 rounded-card border border-line bg-surface-1 p-4 text-center">
          <span className={STEP_LABEL}>Step 1: Copy verification code</span>
          <div className="select-all font-mono text-metric font-semibold tracking-widest text-fg">
            {deviceInfo.user_code}
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(deviceInfo.user_code);
                onCopiedChange(true);
                setTimeout(() => onCopiedChange(false), 3000);
              } catch (_e) {}
            }}
            className="gap-1.5"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-success-fg" />
                <span>Code copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>Copy code</span>
              </>
            )}
          </Button>
        </div>

        <div className="space-y-2">
          <span className={`${STEP_LABEL} text-center`}>Step 2: Enter code on GitHub</span>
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
            className="flex h-8 w-full cursor-pointer items-center justify-center gap-2 rounded-control border border-brand-700 bg-brand px-3 text-body-sm font-medium text-white transition-colors hover:bg-brand-hover"
          >
            <GithubIcon className="h-4 w-4" />
            <span>Open github.com/login/device</span>
            <ExternalLink className="h-3.5 w-3.5 opacity-80" />
          </a>
        </div>

        <div className="space-y-2.5 border-t border-line pt-3 text-center">
          {status === "polling" && (
            <div className="space-y-2">
              <div className="flex items-center justify-center gap-2 text-meta text-fg-subtle">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-info-fg" />
                <span>{statusText}</span>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onCheckNow()}
                disabled={checking}
                className="gap-1.5"
                title="Check right away if you just approved on GitHub"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
                <span>{checking ? "Checking authorization..." : "Check authorization now"}</span>
              </Button>
            </div>
          )}
          {status === "success" && (
            <div className="flex items-center justify-center gap-2 py-1 text-meta font-medium text-success-fg">
              <CheckCircle2 className="h-4 w-4" />
              <span>{statusText}</span>
            </div>
          )}
        </div>
      </div>
    ) : null}

    <div className="flex justify-end pt-2">
      <Button type="button" variant="secondary" onClick={onClose}>
        Close
      </Button>
    </div>
  </Modal>
);
