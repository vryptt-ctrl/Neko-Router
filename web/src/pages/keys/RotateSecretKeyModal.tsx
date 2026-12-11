import { AlertTriangle, Check, CheckCircle2, Copy, RotateCw, Shuffle } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { Badge, Button, IconButton, Input } from "../../components/ui";
import { Modal } from "../../components/ui/Modal";
import { apiRequest, type ClientKeyItem } from "../../lib/api";
import { generateRandomSecretKey } from "./utils";

interface RotateSecretKeyModalProps {
  clientKey: ClientKeyItem;
  copiedId: string | null;
  copyToClipboard: (text: string, id: string) => void;
  onClose: () => void;
  onRotated: () => Promise<void> | void;
}

export const RotateSecretKeyModal: React.FC<RotateSecretKeyModalProps> = ({
  clientKey,
  copiedId,
  copyToClipboard,
  onClose,
  onRotated,
}) => {
  const [customRotateSecretKey, setCustomRotateSecretKey] = useState("");
  const [rotatingSecretLoading, setRotatingSecretLoading] = useState(false);
  const [rotatedSecretResult, setRotatedSecretResult] = useState<{
    key: string;
    displayKey: string;
  } | null>(null);
  const [rotateSecretError, setRotateSecretError] = useState("");

  const handleRotateSecretKey = async () => {
    if (!clientKey) return;
    setRotatingSecretLoading(true);
    setRotateSecretError("");

    try {
      const res = await apiRequest<{ success: boolean; key: string; displayKey: string }>(
        `/api/keys/${clientKey.id}/rotate`,
        {
          method: "POST",
          body: JSON.stringify({
            customKey: customRotateSecretKey.trim() || undefined,
          }),
        },
      );
      setRotatedSecretResult({ key: res.key, displayKey: res.displayKey });
      await onRotated();
    } catch (err: any) {
      setRotateSecretError(err.message || "Failed to rotate secret key");
    } finally {
      setRotatingSecretLoading(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Rotate secret key: ${clientKey.name}`}
      maxWidth="max-w-lg"
      dismissible={!rotatingSecretLoading}
    >
      {rotateSecretError && (
        <div className="mb-4 rounded-control border border-danger-border bg-surface-1 px-3 py-2 text-meta text-danger-fg">
          {rotateSecretError}
        </div>
      )}

      {!rotatedSecretResult ? (
        <div className="space-y-4">
          {/* Security Warning Notice */}
          <div className="space-y-1.5 rounded-card border border-warning-border bg-surface-1 p-3.5">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning-fg" />
              <span className="text-body-sm font-semibold text-fg">
                Immediate invalidation warning
              </span>
              <Badge tone="warning">Destructive</Badge>
            </div>
            <p className="text-meta leading-relaxed text-fg-muted">
              Regenerating this key will immediately revoke the current key (
              <code className="font-mono text-micro text-fg-muted">{clientKey.displayKey}</code>).
              Any downstream applications, AI SDKs, or IDE extensions (Cursor, Cline, OpenAI SDK)
              actively using it will immediately receive 401 Unauthorized errors until updated with
              the new key.
            </p>
          </div>

          {/* Optional Custom Key string */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="rotate-secret-custom-key"
                className="block text-micro font-medium text-fg-muted"
              >
                Custom new key (optional)
              </label>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setCustomRotateSecretKey(generateRandomSecretKey())}
                className="gap-1 font-mono text-micro text-fg-subtle hover:text-fg"
              >
                <Shuffle className="h-3 w-3" />
                <span>Random sk-neko-</span>
              </Button>
            </div>
            <div className="relative">
              <Input
                id="rotate-secret-custom-key"
                type="text"
                value={customRotateSecretKey}
                onChange={(e) => setCustomRotateSecretKey(e.target.value)}
                placeholder="Leave blank to auto-generate a secure random sk-neko-..."
                className="pr-9 font-mono"
              />
              {customRotateSecretKey && (
                <IconButton
                  label="Clear"
                  icon={<span aria-hidden="true">✕</span>}
                  variant="ghost"
                  size="sm"
                  onClick={() => setCustomRotateSecretKey("")}
                  className="absolute right-1 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg"
                />
              )}
            </div>
            <p className="text-micro text-fg-subtle">
              If left blank, a cryptographically secure 28-character key will be generated.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
            <Button variant="secondary" onClick={() => onClose()} disabled={rotatingSecretLoading}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleRotateSecretKey}
              loading={rotatingSecretLoading}
            >
              {rotatingSecretLoading ? (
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
        /* Success State after Rotation */
        <div className="space-y-4">
          <div className="space-y-1 rounded-card border border-success-border bg-surface-1 p-3.5">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success-fg" />
              <span className="text-body-sm font-semibold text-fg">
                Secret key rotated successfully
              </span>
            </div>
            <p className="text-meta text-fg-muted">
              The old key has been permanently invalidated. Copy the new key below and update your
              application.
            </p>
          </div>

          <div className="space-y-1">
            <span className="block text-micro font-medium text-fg-muted">New secret key:</span>
            <div className="flex items-center gap-2 rounded-control border border-line bg-canvas p-2.5 font-mono text-micro text-fg">
              <span className="flex-1 select-all break-all">{rotatedSecretResult.key}</span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => copyToClipboard(rotatedSecretResult.key, "rotated-sk")}
                className="shrink-0"
              >
                {copiedId === "rotated-sk" ? (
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
