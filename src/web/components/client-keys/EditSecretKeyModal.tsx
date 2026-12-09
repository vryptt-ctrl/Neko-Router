import { Gauge, RefreshCw, RotateCcw, ToggleLeft, ToggleRight, Zap } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { type ApiKeyItem, apiRequest, type ClientKeyItem } from "../../lib/api";

interface EditSecretKeyModalProps {
  clientKey: ClientKeyItem;
  routerApiKeys: ApiKeyItem[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export const EditSecretKeyModal: React.FC<EditSecretKeyModalProps> = ({
  clientKey,
  routerApiKeys,
  onClose,
  onSaved,
}) => {
  const hasRate =
    clientKey.rateLimit !== null && clientKey.rateLimit !== undefined && clientKey.rateLimit > 0;
  const hasToken =
    clientKey.tokenLimit !== null && clientKey.tokenLimit !== undefined && clientKey.tokenLimit > 0;

  const [editSecretName, setEditSecretName] = useState(clientKey.name);
  const [editSecretApiKeyId, setEditSecretApiKeyId] = useState(
    clientKey.apiKeyId || routerApiKeys[0]?.id || "",
  );
  const [editSecretRateLimitType, setEditSecretRateLimitType] = useState<"unlimited" | "custom">(
    hasRate ? "custom" : "unlimited",
  );
  const [editSecretRateLimit, setEditSecretRateLimit] = useState<number | "">(
    hasRate ? clientKey.rateLimit! : 60,
  );
  const [editSecretTokenLimitType, setEditSecretTokenLimitType] = useState<"unlimited" | "custom">(
    hasToken ? "custom" : "unlimited",
  );
  const [editSecretTokenLimit, setEditSecretTokenLimit] = useState<number | "">(
    hasToken ? clientKey.tokenLimit! : 1000000,
  );
  const [editSecretUsedTokens, setEditSecretUsedTokens] = useState<number>(
    clientKey.usedTokens || 0,
  );
  const [editSecretIsActive, setEditSecretIsActive] = useState<boolean>(!!clientKey.isActive);
  const [savingSecretEdit, setSavingSecretEdit] = useState(false);
  const [secretEditError, setSecretEditError] = useState("");

  const handleSaveSecretEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientKey) return;
    setSavingSecretEdit(true);
    setSecretEditError("");

    try {
      const finalRateLimit =
        editSecretRateLimitType === "custom" && Number(editSecretRateLimit) > 0
          ? Number(editSecretRateLimit)
          : null;
      const finalTokenLimit =
        editSecretTokenLimitType === "custom" && Number(editSecretTokenLimit) > 0
          ? Number(editSecretTokenLimit)
          : null;

      await apiRequest(`/api/keys/${clientKey.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editSecretName.trim(),
          apiKeyId: editSecretApiKeyId || null,
          rateLimit: finalRateLimit,
          tokenLimit: finalTokenLimit,
          usedTokens: Math.max(0, Number(editSecretUsedTokens) || 0),
          isActive: editSecretIsActive,
        }),
      });

      onClose();
      await onSaved();
    } catch (err: any) {
      setSecretEditError(err.message || "Failed to update secret key");
    } finally {
      setSavingSecretEdit(false);
    }
  };

  const adjustEditTokenLimit = (delta: number) => {
    if (editSecretTokenLimitType === "unlimited") {
      setEditSecretTokenLimitType("custom");
      setEditSecretTokenLimit(Math.max(1000, 1000000 + delta));
    } else {
      const current = Number(editSecretTokenLimit) || 0;
      setEditSecretTokenLimit(Math.max(1000, current + delta));
    }
  };

  const setRateLimitPreset = (val: number | "unlimited") => {
    if (val === "unlimited") {
      setEditSecretRateLimitType("unlimited");
    } else {
      setEditSecretRateLimitType("custom");
      setEditSecretRateLimit(val);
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
        className="w-full max-w-lg skeuo-modal rounded-lg p-6 max-h-[92vh] overflow-y-auto"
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
          <div className="flex items-center justify-between flex-1">
            <h3 className="text-sm font-bold text-fg">Edit Key Limits: {clientKey.name}</h3>
            <span className="font-mono text-[11px] text-fg-subtle">{clientKey.displayKey}</span>
          </div>
        </div>

        {secretEditError && (
          <div className="mb-4 p-2.5 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs">
            {secretEditError}
          </div>
        )}

        <form onSubmit={handleSaveSecretEdit} className="space-y-4 text-xs">
          {/* Key Label & Active Status */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="edit-secret-name" className="block font-medium text-fg-muted mb-1">
                Label / Application Name *
              </label>
              <input
                id="edit-secret-name"
                type="text"
                required
                value={editSecretName}
                onChange={(e) => setEditSecretName(e.target.value)}
                className="w-full px-3 py-2 rounded-md skeuo-inset text-fg focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>

            <div>
              <label htmlFor="edit-secret-status" className="block font-medium text-fg-muted mb-1">
                Status
              </label>
              <button
                id="edit-secret-status"
                type="button"
                onClick={() => setEditSecretIsActive(!editSecretIsActive)}
                className={`w-full px-3 py-2 rounded-md border flex items-center justify-between font-semibold transition-colors cursor-pointer ${editSecretIsActive ? "bg-success-bg border-success-border text-success-fg" : "bg-surface-3 border-line text-fg-subtle"}`}
              >
                <span>{editSecretIsActive ? "Active" : "Disabled"}</span>
                {editSecretIsActive ? (
                  <ToggleRight className="w-5 h-5 text-success-fg" />
                ) : (
                  <ToggleLeft className="w-5 h-5 text-fg-subtle" />
                )}
              </button>
            </div>
          </div>

          {/* Owner Router API Key */}
          <div>
            <label htmlFor="edit-secret-owner-key" className="block font-medium text-fg-muted mb-1">
              Parent Router API Key (Owner)
            </label>
            <select
              id="edit-secret-owner-key"
              value={editSecretApiKeyId}
              onChange={(e) => setEditSecretApiKeyId(e.target.value)}
              className="w-full px-3 py-2 rounded-md skeuo-inset text-fg focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="">Unassigned</option>
              {routerApiKeys.map((ak) => (
                <option key={ak.id} value={ak.id}>
                  {ak.name} ({ak.displayKey})
                </option>
              ))}
            </select>
            <p className="mt-1 text-[10px] text-fg-subtle">
              Select which router management key owns and administers this AI client key.
            </p>
          </div>

          {/* SECTION: Token Quota Limiter */}
          <div className="p-3.5 rounded-xl border border-line bg-surface-2 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-semibold text-fg flex items-center space-x-1.5">
                  <Zap className="w-4 h-4 text-brand-400" />
                  <span>Token Quota Limit</span>
                </span>
                <p className="text-[10px] text-fg-subtle mt-0.5">
                  Enforces maximum cumulative token consumption across all models.
                </p>
              </div>

              {/* Mode Selector Pill */}
              <div className="flex items-center p-0.5 rounded-md bg-surface-3 border border-line text-[11px]">
                <button
                  type="button"
                  onClick={() => setEditSecretTokenLimitType("unlimited")}
                  className={`px-2.5 py-0.5 rounded font-medium transition-colors cursor-pointer ${editSecretTokenLimitType === "unlimited" ? "bg-surface-2 text-fg shadow-xs" : "text-fg-muted hover:text-fg"}`}
                >
                  Unlimited
                </button>
                <button
                  type="button"
                  onClick={() => setEditSecretTokenLimitType("custom")}
                  className={`px-2.5 py-0.5 rounded font-medium transition-colors cursor-pointer ${editSecretTokenLimitType === "custom" ? "bg-surface-2 text-brand-300 font-semibold shadow-xs" : "text-fg-muted hover:text-fg"}`}
                >
                  Custom Limit
                </button>
              </div>
            </div>

            {editSecretTokenLimitType === "custom" && (
              <div className="space-y-2 pt-1">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[11px] text-fg-subtle">Allocated Token Limit:</span>
                    {typeof editSecretTokenLimit === "number" && (
                      <span className="font-mono text-[11px] font-semibold text-brand-300">
                        {editSecretTokenLimit.toLocaleString()} tokens
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    min={1}
                    required
                    value={editSecretTokenLimit}
                    onChange={(e) =>
                      setEditSecretTokenLimit(e.target.value ? Number(e.target.value) : "")
                    }
                    placeholder="e.g. 1000000"
                    className="w-full px-3 py-2 rounded-md skeuo-inset font-mono text-fg focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>

                {/* Quick Delta Buttons to Add/Subtract Quota */}
                <div>
                  <span className="text-[10px] text-fg-subtle block mb-1">
                    Quick Adjust Token Quota (Add / Subtract):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => adjustEditTokenLimit(100000)}
                      className="skeuo-btn px-2 py-0.5 rounded text-[10px] font-mono text-success-fg cursor-pointer"
                    >
                      +100K
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustEditTokenLimit(500000)}
                      className="skeuo-btn px-2 py-0.5 rounded text-[10px] font-mono text-success-fg cursor-pointer"
                    >
                      +500K
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustEditTokenLimit(1000000)}
                      className="skeuo-btn px-2 py-0.5 rounded text-[10px] font-mono text-success-fg cursor-pointer font-bold"
                    >
                      +1M
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustEditTokenLimit(5000000)}
                      className="skeuo-btn px-2 py-0.5 rounded text-[10px] font-mono text-success-fg cursor-pointer font-bold"
                    >
                      +5M
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustEditTokenLimit(-100000)}
                      className="skeuo-btn px-2 py-0.5 rounded text-[10px] font-mono text-danger-fg cursor-pointer"
                    >
                      -100K
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustEditTokenLimit(-500000)}
                      className="skeuo-btn px-2 py-0.5 rounded text-[10px] font-mono text-danger-fg cursor-pointer"
                    >
                      -500K
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Current Token Usage & Reset Used Tokens Control */}
            <div className="pt-2 border-t border-line">
              <div className="flex items-center justify-between text-[11px] mb-1.5">
                <span className="text-fg-subtle">Consumed Usage:</span>
                <div className="flex items-center space-x-2">
                  <span className="font-mono font-bold text-fg">
                    {editSecretUsedTokens.toLocaleString()} tokens
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditSecretUsedTokens(0)}
                    className="text-[10px] px-2 py-0.5 rounded skeuo-btn text-brand-300 cursor-pointer flex items-center space-x-1"
                    title="Reset consumed tokens counter back to 0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset to 0</span>
                  </button>
                </div>
              </div>
              {editSecretTokenLimitType === "custom" && Number(editSecretTokenLimit) > 0 && (
                <div className="w-full h-1.5 rounded-sm bg-surface-3 overflow-hidden">
                  <div
                    className={`h-full rounded-sm transition-all ${editSecretUsedTokens >= Number(editSecretTokenLimit) ? "bg-danger-solid" : (editSecretUsedTokens / Number(editSecretTokenLimit)) * 100 > 80 ? "bg-warning-solid" : "bg-brand"}`}
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (editSecretUsedTokens / Number(editSecretTokenLimit || 1)) * 100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* SECTION: Rate Limit (req/min) */}
          <div className="p-3.5 rounded-xl border border-line bg-surface-2 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-semibold text-fg flex items-center space-x-1.5">
                  <Gauge className="w-4 h-4 text-success-fg" />
                  <span>Rate Limit (req/min)</span>
                </span>
                <p className="text-[10px] text-fg-subtle mt-0.5">
                  Sliding 60-second window maximum request frequency limit.
                </p>
              </div>

              {/* Mode Selector Pill */}
              <div className="flex items-center p-0.5 rounded-md bg-surface-3 border border-line text-[11px]">
                <button
                  type="button"
                  onClick={() => setRateLimitPreset("unlimited")}
                  className={`px-2.5 py-0.5 rounded font-medium transition-colors cursor-pointer ${editSecretRateLimitType === "unlimited" ? "bg-surface-2 text-fg shadow-xs" : "text-fg-muted hover:text-fg"}`}
                >
                  Unlimited
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditSecretRateLimitType("custom");
                    if (!editSecretRateLimit) setEditSecretRateLimit(60);
                  }}
                  className={`px-2.5 py-0.5 rounded font-medium transition-colors cursor-pointer ${editSecretRateLimitType === "custom" ? "bg-surface-2 text-success-fg font-semibold shadow-xs" : "text-fg-muted hover:text-fg"}`}
                >
                  Custom Limit
                </button>
              </div>
            </div>

            {editSecretRateLimitType === "custom" && (
              <div className="space-y-2 pt-1">
                <input
                  type="number"
                  min={1}
                  required
                  value={editSecretRateLimit}
                  onChange={(e) =>
                    setEditSecretRateLimit(e.target.value ? Number(e.target.value) : "")
                  }
                  placeholder="e.g. 60"
                  className="w-full px-3 py-2 rounded-md skeuo-inset font-mono text-fg focus:outline-none focus:ring-1 focus:ring-ring"
                />

                {/* Presets */}
                <div className="flex items-center space-x-1.5">
                  <span className="text-[10px] text-fg-subtle">Presets:</span>
                  {[15, 30, 60, 120, 300].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRateLimitPreset(preset)}
                      className={`skeuo-btn px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer transition-colors ${editSecretRateLimit === preset ? "border-success-border text-success-fg font-bold" : "text-fg-muted"}`}
                    >
                      {preset}/m
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Modal Buttons */}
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
              disabled={savingSecretEdit}
              className="skeuo-btn-primary px-4 py-2 rounded-md text-xs font-semibold cursor-pointer flex items-center space-x-1.5"
            >
              {savingSecretEdit ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <span>Save Changes</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
