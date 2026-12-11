import type React from "react";
import { useState } from "react";
import { Button, Field, Input, Textarea } from "../../components/ui";
import { Modal } from "../../components/ui/Modal";
import { type ApiKeyItem, apiRequest } from "../../lib/api";

interface EditRouterKeyModalProps {
  apiKey: ApiKeyItem;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export const EditRouterKeyModal: React.FC<EditRouterKeyModalProps> = ({
  apiKey,
  onClose,
  onSaved,
}) => {
  const [editApiKeyName, setEditApiKeyName] = useState(apiKey.name);
  const [editApiKeyDesc, setEditApiKeyDesc] = useState(apiKey.description || "");
  const [savingApiKeyEdit, setSavingApiKeyEdit] = useState(false);
  const [apiKeyEditError, setApiKeyEditError] = useState("");

  const handleSaveApiKeyEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey) return;
    setSavingApiKeyEdit(true);
    setApiKeyEditError("");

    try {
      await apiRequest(`/api/router-keys/${apiKey.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editApiKeyName.trim(),
          description: editApiKeyDesc.trim() || null,
        }),
      });
      onClose();
      await onSaved();
    } catch (err: any) {
      setApiKeyEditError(err.message || "Failed to update router API key");
    } finally {
      setSavingApiKeyEdit(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Edit router API key: ${apiKey.name}`} maxWidth="max-w-lg">
      {apiKeyEditError && (
        <div className="mb-4 rounded-control border border-danger-border bg-surface-1 px-3 py-2 text-meta text-danger-fg">
          {apiKeyEditError}
        </div>
      )}

      <form onSubmit={handleSaveApiKeyEdit} className="space-y-4">
        <Field label="API Key Name / Purpose *" htmlFor="edit-router-key-name">
          <Input
            id="edit-router-key-name"
            type="text"
            required
            value={editApiKeyName}
            onChange={(e) => setEditApiKeyName(e.target.value)}
          />
        </Field>

        <Field label="Description / Note" htmlFor="edit-router-key-description">
          <Textarea
            id="edit-router-key-description"
            rows={2}
            value={editApiKeyDesc}
            onChange={(e) => setEditApiKeyDesc(e.target.value)}
          />
        </Field>

        <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
          <Button variant="secondary" onClick={() => onClose()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={savingApiKeyEdit}>
            {savingApiKeyEdit ? "Saving..." : "Save changes"}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
