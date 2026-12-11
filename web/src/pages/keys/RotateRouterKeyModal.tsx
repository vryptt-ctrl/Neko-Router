import { AlertTriangle, Check, CheckCircle2, Copy, RotateCw, Shuffle } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { Badge, Button, Input } from "../../components/ui";
import { Modal } from "../../components/ui/Modal";
import { type ApiKeyItem, apiRequest } from "../../lib/api";
import { generateRandomApiKey } from "./utils";

interface RotateRouterKeyModalProps {
  apiKey: ApiKeyItem;
  copiedId: string | null;
  copyToClipboard: (text: string, id: string) => void;
  onClose: () => void;
  onRotated: () => Promise<void> | void;
}

export const RotateRouterKeyModal: React.FC<RotateRouterKeyModalProps> = ({
  apiKey,
  copiedId,
  copyToClipboard,
  onClose,
  onRotated,
}) => {
  const [customRotateApiKey, setCustomRotateApiKey] = useState("");
  const [rotatingApiKeyLoading, setRotatingApiKeyLoading] = useState(false);
  const [rotatedApiKeyResult, setRotatedApiKeyResult] = useState<{
    key: string;
    displayKey: string;
  } | null>(null);
  const [rotateApiKeyError, setRotateApiKeyError] = useState("");

  const handleRotateApiKey = async () => {
    if (!apiKey) return;
    setRotatingApiKeyLoading(true);
    setRotateApiKeyError("");

    try {
      const res = await apiRequest<{ success: boolean; key: string; displayKey: string }>(
        `/api/router-keys/${apiKey.id}/rotate`,
        {
          method: "POST",
          body: JSON.stringify({
            customKey: customRotateApiKey.trim() || undefined,
          }),
        },
      );
      setRotatedApiKeyResult({ key: res.key, displayKey: res.displayKey });
      await onRotated();
    } catch (err: any) {
      setRotateApiKeyError(err.message || "Failed to rotate Router API key");
    } finally {
      setRotatingApiKeyLoading(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Rotate router API key: ${apiKey.name}`}
      maxWidth="max-w-lg"
      dismissible={!rotatingApiKeyLoading}
    >
      {rotateApiKeyError && (
        <div className="mb-4 rounded-control border border-danger-border bg-surface-1 px-3 py-2 text-meta text-danger-fg">
          {rotateApiKeyError}
        </div>
      )}

      {!rotatedApiKeyResult ? (
        <div className="space-y-4">
          <div className="space-y-1.5 rounded-card border border-warning-border bg-surface-1 p-3.5">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning-fg" />
              <span className="text-body-sm font-semibold text-fg">Invalidation warning</span>
              <Badge tone="warning">Destructive</Badge>
            </div>
            <p className="text-meta leading-relaxed text-fg-muted">
              Regenerating this Router API Key will immediately revoke{" "}
              <code className="font-mono text-micro text-fg-muted">{apiKey.displayKey}</code>.
              External scripts or automations using this key to access management APIs will fail
              until updated.
            </p>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="rotate-router-key-custom"
                className="block text-micro font-medium text-fg-muted"
              >
                Custom new key (optional)
              </label>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setCustomRotateApiKey(generateRandomApiKey())}
                className="gap-1 font-mono text-micro text-fg-subtle hover:text-fg"
              >
                <Shuffle className="h-3 w-3" />
                <span>Random nr-api-</span>
              </Button>
            </div>
            <Input
              id="rotate-router-key-custom"
              type="text"
              value={customRotateApiKey}
              onChange={(e) => setCustomRotateApiKey(e.target.value)}
              placeholder="Leave blank to auto-generate nr-api-..."
              className="font-mono"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
            <Button variant="secondary" onClick={() => onClose()} disabled={rotatingApiKeyLoading}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleRotateApiKey} loading={rotatingApiKeyLoading}>
              {rotatingApiKeyLoading ? (
                <span>Rotating...</span>
              ) : (
                <>
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>Confirm & rotate key</span>
                </>
              )}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1 rounded-card border border-success-border bg-surface-1 p-3.5">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success-fg" />
              <span className="text-body-sm font-semibold text-fg">
                Router API key rotated successfully
              </span>
            </div>
            <p className="text-meta text-fg-muted">
              The previous key has been revoked. Copy your new integration key below.
            </p>
          </div>

          <div className="space-y-1">
            <span className="block text-micro font-medium text-fg-muted">
              New integration API key:
            </span>
            <div className="flex items-center gap-2 rounded-control border border-line bg-canvas p-2.5 font-mono text-micro text-fg">
              <span className="flex-1 select-all break-all">{rotatedApiKeyResult.key}</span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => copyToClipboard(rotatedApiKeyResult.key, "rotated-ak")}
                className="shrink-0"
              >
                {copiedId === "rotated-ak" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-success-fg" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy key</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-end border-t border-line pt-3">
            <Button variant="primary" onClick={() => onClose()}>
              Done
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
