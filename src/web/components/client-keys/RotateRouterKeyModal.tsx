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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim backdrop-blur-xs p-4 animate-fadeIn"
      onClick={() => {
        if (!rotatingApiKeyLoading) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !rotatingApiKeyLoading) onClose();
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
            if (!rotatingApiKeyLoading) onClose();
          }
        }}
        role="document"
      >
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
          <h3 className="text-sm font-bold text-fg">Rotate Router API Key: {apiKey.name}</h3>
        </div>

        {rotateApiKeyError && (
          <div className="mb-4 p-2.5 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs">
            {rotateApiKeyError}
          </div>
        )}

        {!rotatedApiKeyResult ? (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-warning-bg border border-warning-border text-warning-fg space-y-1.5">
              <div className="flex items-center space-x-2 font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0 text-warning-fg" />
                <span>Invalidation Warning</span>
              </div>
              <p className="text-[11px] leading-relaxed text-warning-fg">
                Regenerating this Router API Key will immediately revoke{" "}
                <code className="font-mono">{apiKey.displayKey}</code>. External scripts or
                automations using this key to access management APIs will fail until updated.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="rotate-router-key-custom" className="font-medium text-fg-muted">
                  Custom New Key (optional)
                </label>
                <button
                  type="button"
                  onClick={() => setCustomRotateApiKey(generateRandomApiKey())}
                  className="text-[11px] font-mono text-fg-subtle hover:text-fg flex items-center space-x-1 cursor-pointer transition-colors"
                >
                  <Shuffle className="w-3 h-3" />
                  <span>Random nr-api-</span>
                </button>
              </div>
              <input
                id="rotate-router-key-custom"
                type="text"
                value={customRotateApiKey}
                onChange={(e) => setCustomRotateApiKey(e.target.value)}
                placeholder="Leave blank to auto-generate nr-api-..."
                className="w-full px-3 py-2 rounded-md skeuo-inset font-mono text-fg focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>

            <div className="flex items-center justify-end space-x-2 pt-3 border-t border-line">
              <button
                type="button"
                onClick={() => onClose()}
                disabled={rotatingApiKeyLoading}
                className="skeuo-btn px-3.5 py-2 rounded-md text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRotateApiKey}
                disabled={rotatingApiKeyLoading}
                className="skeuo-btn px-4 py-2 rounded-md text-xs font-semibold bg-warning-solid text-fg-inverse hover:bg-warning-solid border border-warning-border cursor-pointer flex items-center space-x-1.5"
              >
                {rotatingApiKeyLoading ? (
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
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-success-bg border border-success-border text-success-fg space-y-1">
              <div className="flex items-center space-x-2 font-bold text-sm">
                <CheckCircle2 className="w-4 h-4 text-success-fg shrink-0" />
                <span>Router API Key Rotated Successfully!</span>
              </div>
              <p className="text-[11px] text-success-fg">
                The previous key has been revoked. Copy your new integration key below.
              </p>
            </div>

            <div>
              <span className="block font-medium text-fg-muted mb-1">New Integration API Key:</span>
              <div className="flex items-center space-x-2 p-2.5 rounded-lg skeuo-inset bg-surface-2 border border-line font-mono text-xs text-fg break-all">
                <span className="flex-1 select-all">{rotatedApiKeyResult.key}</span>
                <button
                  type="button"
                  onClick={() => copyToClipboard(rotatedApiKeyResult.key, "rotated-ak")}
                  className="skeuo-btn px-3 py-1.5 rounded-md font-semibold text-xs text-success-fg flex items-center space-x-1 shrink-0 cursor-pointer"
                >
                  {copiedId === "rotated-ak" ? (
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
