import { Shuffle } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { apiRequest } from "../../lib/api";
import { generateRandomApiKey } from "./utils";

interface CreateRouterKeyModalProps {
  onClose: () => void;
  onCreated: () => Promise<void> | void;
}

export const CreateRouterKeyModal: React.FC<CreateRouterKeyModalProps> = ({
  onClose,
  onCreated,
}) => {
  const [newApiKeyName, setNewApiKeyName] = useState("");
  const [newApiKeyDesc, setNewApiKeyDesc] = useState("");
  const [newCustomApiKey, setNewCustomApiKey] = useState("");
  const [creatingApiKey, setCreatingApiKey] = useState(false);
  const [apiKeyError, setApiKeyError] = useState("");

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiKeyError("");
    setCreatingApiKey(true);

    try {
      await apiRequest("/api/router-keys", {
        method: "POST",
        body: JSON.stringify({
          name: newApiKeyName,
          description: newApiKeyDesc || undefined,
          customKey: newCustomApiKey || undefined,
        }),
      });
      onClose();
      await onCreated();
    } catch (err: any) {
      setApiKeyError(err.message || "Failed to create router API key");
    } finally {
      setCreatingApiKey(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim backdrop-blur-xs p-4 animate-fadeIn"
      onClick={() => onClose()}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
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
            onClose();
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
          <h3 className="text-sm font-bold text-fg">Create Router Integration API Key</h3>
        </div>

        {apiKeyError && (
          <div className="mb-4 p-2.5 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs">
            {apiKeyError}
          </div>
        )}

        <form onSubmit={handleCreateApiKey} className="space-y-4 text-xs">
          <div>
            <label
              htmlFor="create-router-key-name"
              className="block font-medium text-fg-muted mb-1"
            >
              API Key Name / Purpose *
            </label>
            <input
              id="create-router-key-name"
              type="text"
              required
              value={newApiKeyName}
              onChange={(e) => setNewApiKeyName(e.target.value)}
              placeholder="e.g. Master Backend, CI/CD Pipeline, Admin Integration"
              className="w-full px-3 py-2 rounded-md skeuo-inset text-fg focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <label
              htmlFor="create-router-key-description"
              className="block font-medium text-fg-muted mb-1"
            >
              Description / Note (optional)
            </label>
            <textarea
              id="create-router-key-description"
              rows={2}
              value={newApiKeyDesc}
              onChange={(e) => setNewApiKeyDesc(e.target.value)}
              placeholder="e.g. Key for external management script that creates and monitors client keys"
              className="w-full px-3 py-2 rounded-md skeuo-inset text-fg focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="create-router-key-custom" className="font-medium text-fg-muted">
                Custom Key String (optional)
              </label>
              <button
                type="button"
                onClick={() => setNewCustomApiKey(generateRandomApiKey())}
                className="text-[11px] font-mono text-fg-subtle hover:text-fg flex items-center space-x-1 cursor-pointer transition-colors"
                title="Generate random nr-api- key"
              >
                <Shuffle className="w-3 h-3" />
                <span>Random nr-api-</span>
              </button>
            </div>
            <div className="relative">
              <input
                id="create-router-key-custom"
                type="text"
                value={newCustomApiKey}
                onChange={(e) => setNewCustomApiKey(e.target.value)}
                placeholder="Leave blank to auto-generate nr-api-..."
                className="w-full px-3 py-2 rounded-md skeuo-inset font-mono text-fg focus:outline-none focus:ring-1 focus:ring-ring pr-9"
              />
              {newCustomApiKey && (
                <button
                  type="button"
                  onClick={() => setNewCustomApiKey("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg text-xs cursor-pointer"
                  title="Clear"
                >
                  ✕
                </button>
              )}
            </div>
            <p className="mt-1 text-[10px] text-fg-subtle">
              Custom key will be formatted with{" "}
              <code className="font-mono font-semibold">nr-api-</code> prefix automatically.
            </p>
          </div>

          <div className="flex items-center justify-end space-x-2 pt-3 border-t border-line">
            <button
              type="button"
              onClick={() => onClose()}
              className="skeuo-btn px-3.5 py-2 rounded-md text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingApiKey}
              className="skeuo-btn-primary px-4 py-2 rounded-md text-xs font-semibold cursor-pointer"
            >
              {creatingApiKey ? "Creating..." : "Create API Key"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
