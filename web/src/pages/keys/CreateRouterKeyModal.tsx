import { Shuffle } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { Button, Field, IconButton, Input, Textarea } from "../../components/ui";
import { Modal } from "../../components/ui/Modal";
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
    <Modal open onClose={onClose} title="Create router API key" maxWidth="max-w-lg">
      {apiKeyError && (
        <div className="mb-4 rounded-control border border-danger-border bg-surface-1 px-3 py-2 text-meta text-danger-fg">
          {apiKeyError}
        </div>
      )}

      <form onSubmit={handleCreateApiKey} className="space-y-4">
        <Field label="API key name / purpose *" htmlFor="create-router-key-name">
          <Input
            id="create-router-key-name"
            type="text"
            required
            value={newApiKeyName}
            onChange={(e) => setNewApiKeyName(e.target.value)}
            placeholder="e.g. Master Backend, CI/CD Pipeline, Admin Integration"
          />
        </Field>

        <Field label="Description / note (optional)" htmlFor="create-router-key-description">
          <Textarea
            id="create-router-key-description"
            rows={2}
            value={newApiKeyDesc}
            onChange={(e) => setNewApiKeyDesc(e.target.value)}
            placeholder="e.g. Key for external management script that creates and monitors client keys"
          />
        </Field>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="create-router-key-custom"
              className="block text-micro font-medium text-fg-muted"
            >
              Custom key string (optional)
            </label>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setNewCustomApiKey(generateRandomApiKey())}
              className="gap-1 font-mono text-micro text-fg-subtle hover:text-fg"
              title="Generate random nr-api- key"
            >
              <Shuffle className="h-3 w-3" />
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
                className="absolute right-1 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg"
              />
            )}
          </div>
          <p className="text-micro text-fg-subtle">
            Custom key will be formatted with{" "}
            <code className="font-mono font-semibold">nr-api-</code> prefix automatically.
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
          <Button variant="secondary" onClick={() => onClose()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={creatingApiKey}>
            {creatingApiKey ? "Creating..." : "Create API key"}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
