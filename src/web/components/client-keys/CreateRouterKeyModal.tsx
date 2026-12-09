import { Shuffle } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { apiRequest } from "../../lib/api";
import { Button, Field, IconButton, Input, Textarea } from "../ui";
import { Modal } from "../ui/Modal";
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
    <Modal open onClose={onClose} ariaLabel="Create Router Integration API Key" maxWidth="max-w-lg">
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
        <Field label="API Key Name / Purpose *" htmlFor="create-router-key-name">
          <Input
            id="create-router-key-name"
            type="text"
            required
            value={newApiKeyName}
            onChange={(e) => setNewApiKeyName(e.target.value)}
            placeholder="e.g. Master Backend, CI/CD Pipeline, Admin Integration"
          />
        </Field>

        <Field label="Description / Note (optional)" htmlFor="create-router-key-description">
          <Textarea
            id="create-router-key-description"
            rows={2}
            value={newApiKeyDesc}
            onChange={(e) => setNewApiKeyDesc(e.target.value)}
            placeholder="e.g. Key for external management script that creates and monitors client keys"
          />
        </Field>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="create-router-key-custom" className="font-medium text-fg-muted">
              Custom Key String (optional)
            </label>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setNewCustomApiKey(generateRandomApiKey())}
              className="h-auto gap-1 px-0 py-0 font-mono text-[11px] text-fg-subtle hover:bg-transparent hover:text-fg"
              title="Generate random nr-api- key"
            >
              <Shuffle className="w-3 h-3" />
              <span>Random nr-api-</span>
            </Button>
          </div>
          <div className="relative">
            <Input
              id="create-router-key-custom"
              type="text"
              value={newCustomApiKey}
              onChange={(e) => setNewCustomApiKey(e.target.value)}
              placeholder="Leave blank to auto-generate nr-api-..."
              className="pr-9 font-mono"
            />
            {newCustomApiKey && (
              <IconButton
                label="Clear"
                icon={<span aria-hidden="true">✕</span>}
                variant="ghost"
                size="sm"
                onClick={() => setNewCustomApiKey("")}
                className="absolute right-2.5 top-1/2 h-auto w-auto -translate-y-1/2 p-0 text-xs text-fg-subtle hover:text-fg"
              />
            )}
          </div>
          <p className="mt-1 text-[10px] text-fg-subtle">
            Custom key will be formatted with{" "}
            <code className="font-mono font-semibold">nr-api-</code> prefix automatically.
          </p>
        </div>

        <div className="flex items-center justify-end space-x-2 pt-3 border-t border-line">
          <Button
            variant="secondary"
            onClick={() => onClose()}
            className="h-auto px-3.5 py-2 text-xs font-medium"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={creatingApiKey}
            className="h-auto px-4 py-2 text-xs font-semibold"
          >
            {creatingApiKey ? "Creating..." : "Create API Key"}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
