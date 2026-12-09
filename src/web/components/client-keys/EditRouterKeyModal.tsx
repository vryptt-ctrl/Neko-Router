import type React from "react";
import { useState } from "react";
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
          <div>
            <label htmlFor="edit-router-key-name" className="block font-medium text-fg-muted mb-1">
              API Key Name / Purpose *
            </label>
            <input
              id="edit-router-key-name"
              type="text"
              required
              value={editApiKeyName}
              onChange={(e) => setEditApiKeyName(e.target.value)}
              className="w-full px-3 py-2 rounded-md skeuo-inset text-fg focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>

          <div>
            <label
              htmlFor="edit-router-key-description"
              className="block font-medium text-fg-muted mb-1"
            >
              Description / Note
            </label>
            <textarea
              id="edit-router-key-description"
              rows={2}
              value={editApiKeyDesc}
              onChange={(e) => setEditApiKeyDesc(e.target.value)}
              className="w-full px-3 py-2 rounded-md skeuo-inset text-fg focus:outline-none focus:ring-1 focus:ring-ring"
            />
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
              disabled={savingApiKeyEdit}
              className="skeuo-btn-primary px-4 py-2 rounded-md text-xs font-semibold cursor-pointer"
            >
              {savingApiKeyEdit ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
