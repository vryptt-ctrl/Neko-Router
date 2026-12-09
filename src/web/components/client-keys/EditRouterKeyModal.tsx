import type React from "react";
import { useState } from "react";
import { type ApiKeyItem, apiRequest } from "../../lib/api";
import { Button, Field, Input, Textarea } from "../ui";
import { Modal } from "../ui/Modal";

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
    <Modal
      open
      onClose={onClose}
      ariaLabel={`Edit Router API Key: ${apiKey.name}`}
      maxWidth="max-w-lg"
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
        <h3 className="text-sm font-bold text-fg">Edit Router API Key: {apiKey.name}</h3>
      </div>

      {apiKeyEditError && (
        <div className="mb-4 p-2.5 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs">
          {apiKeyEditError}
        </div>
      )}

      <form onSubmit={handleSaveApiKeyEdit} className="space-y-4 text-xs">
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
            loading={savingApiKeyEdit}
            className="h-auto px-4 py-2 text-xs font-semibold"
          >
            {savingApiKeyEdit ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
