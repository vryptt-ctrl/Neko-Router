import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  RefreshCw,
  RotateCw,
  Shuffle,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim backdrop-blur-xs p-4 animate-fadeIn"
      onClick={() => {
        if (!rotatingSecretLoading) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !rotatingSecretLoading) onClose();
      }}
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
    >
      <div
        className="w-full max-w-lg skeuo-modal rounded-lg p-6"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            if (!rotatingSecretLoading) onClose();
          }
        }}
        role="document"
      >
        {/* macOS Dot Header */}
        <div className="flex items-center space-x-3 mb-4 pb-2 border-b border-line">
          <div className="flex items-center space-x-1.5">
            <button
              type="button"
              onClick={() => onClose()}
              className="w-3 h-3 rounded-full skeuo-btn-danger transition-colors inline-block cursor-pointer"
              title="Close"
            />
            <span className="w-3 h-3 rounded-full bg-warning-solid inline-block" />
            <span className="w-3 h-3 rounded-full bg-success-solid inline-block" />
          </div>
          <h3 className="text-sm font-bold text-fg">Rotate Secret Key: {clientKey.name}</h3>
        </div>

        {rotateSecretError && (
          <div className="mb-4 p-2.5 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs">
            {rotateSecretError}
          </div>
        )}

        {!rotatedSecretResult ? (
          <div className="space-y-4 text-xs">
            {/* Security Warning Notice */}
            <div className="p-3.5 rounded-xl bg-warning-bg border border-warning-border text-warning-fg space-y-1.5">
              <div className="flex items-center space-x-2 font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0 text-warning-fg" />
                <span>Immediate Invalidation Warning</span>
              </div>
              <p className="text-[11px] leading-relaxed text-warning-fg">
                Regenerating this key will immediately revoke the current key (
                <code className="font-mono">{clientKey.displayKey}</code>). Any downstream
                applications, AI SDKs, or IDE extensions (Cursor, Cline, OpenAI SDK) actively using
                it will immediately receive 401 Unauthorized errors until updated with the new key.
              </p>
            </div>

            {/* Optional Custom Key string */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="rotate-secret-custom-key" className="font-medium text-fg-muted">
                  Custom New Key (optional)
                </label>
                <button
                  type="button"
                  onClick={() => setCustomRotateSecretKey(generateRandomSecretKey())}
                  className="text-[11px] font-mono text-warning-fg hover:text-warning-fg flex items-center space-x-1 cursor-pointer transition-colors"
                >
                  <Shuffle className="w-3 h-3" />
                  <span>Random sk-neko-</span>
                </button>
              </div>
              <div className="relative">
                <input
                  id="rotate-secret-custom-key"
                  type="text"
                  value={customRotateSecretKey}
                  onChange={(e) => setCustomRotateSecretKey(e.target.value)}
                  placeholder="Leave blank to auto-generate a secure random sk-neko-..."
                  className="w-full px-3 py-2 rounded-md skeuo-inset font-mono text-fg focus:outline-none focus:ring-1 focus:ring-ring pr-9"
                />
                {customRotateSecretKey && (
                  <button
                    type="button"
                    onClick={() => setCustomRotateSecretKey("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg text-xs cursor-pointer"
                    title="Clear"
                  >
                    ✕
                  </button>
                )}
              </div>
              <p className="mt-1 text-[10px] text-fg-subtle">
                If left blank, a cryptographically secure 28-character key will be generated.
              </p>
            </div>

            <div className="flex items-center justify-end space-x-2 pt-3 border-t border-line">
              <button
                type="button"
                onClick={() => onClose()}
                disabled={rotatingSecretLoading}
                className="skeuo-btn px-3.5 py-2 rounded-md text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRotateSecretKey}
                disabled={rotatingSecretLoading}
                className="skeuo-btn px-4 py-2 rounded-md text-xs font-semibold bg-warning-solid text-fg-inverse hover:bg-warning-solid border border-warning-border cursor-pointer flex items-center space-x-1.5"
              >
                {rotatingSecretLoading ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Rotating...</span>
                  </>
                ) : (
                  <>
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Confirm & Rotate Key</span>
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          /* Success State after Rotation */
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-success-bg border border-success-border text-success-fg space-y-1">
              <div className="flex items-center space-x-2 font-bold text-sm">
                <CheckCircle2 className="w-4 h-4 text-success-fg shrink-0" />
                <span>Secret Key Rotated Successfully!</span>
              </div>
              <p className="text-[11px] text-success-fg">
                The old key has been permanently invalidated. Copy the new key below and update your
                application.
              </p>
            </div>

            <div>
              <span className="block font-medium text-fg-muted mb-1">New Secret Key:</span>
              <div className="flex items-center space-x-2 p-2.5 rounded-lg skeuo-inset bg-surface-2 border border-line font-mono text-xs text-fg break-all">
                <span className="flex-1 select-all">{rotatedSecretResult.key}</span>
                <button
                  type="button"
                  onClick={() => copyToClipboard(rotatedSecretResult.key, "rotated-sk")}
                  className="skeuo-btn px-3 py-1.5 rounded-md font-semibold text-xs text-brand-300 flex items-center space-x-1 shrink-0 cursor-pointer"
                >
                  {copiedId === "rotated-sk" ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-success-fg" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Key</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end pt-3 border-t border-line">
              <button
                type="button"
                onClick={() => onClose()}
                className="skeuo-btn-primary px-4 py-2 rounded-md text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
