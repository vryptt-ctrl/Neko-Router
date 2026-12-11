import { Gauge, RotateCcw, Zap } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { Button, Card, Field, Input, Select, Toggle } from "../../components/ui";
import { Modal } from "../../components/ui/Modal";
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

  const usagePercentage =
    editSecretTokenLimitType === "custom" && Number(editSecretTokenLimit) > 0
      ? Math.min(100, Math.round((editSecretUsedTokens / Number(editSecretTokenLimit || 1)) * 100))
      : 0;
  const usageTone =
    editSecretUsedTokens >= Number(editSecretTokenLimit)
      ? "bg-danger-solid"
      : usagePercentage > 80
        ? "bg-warning-solid"
        : "bg-success-solid";

  const modeButtonClass = (active: boolean, tone: "brand" | "success" = "brand") =>
    `rounded-control px-2.5 text-micro font-medium ${
      active
        ? `bg-surface-1 ${tone === "success" ? "text-success-fg" : "text-fg"} hover:bg-surface-1`
        : "text-fg-subtle hover:bg-transparent hover:text-fg"
    }`;

  return (
    <Modal open onClose={onClose} title={`Edit key: ${clientKey.name}`} maxWidth="max-w-lg">
      {secretEditError && (
        <div className="mb-4 rounded-control border border-danger-border bg-surface-1 px-3 py-2 text-meta text-danger-fg">
          {secretEditError}
        </div>
      )}

      <form onSubmit={handleSaveSecretEdit} className="space-y-4">
        {/* Key Label & Active Status */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Field label="Label / Application Name *" htmlFor="edit-secret-name">
              <Input
                id="edit-secret-name"
                type="text"
                required
                value={editSecretName}
                onChange={(e) => setEditSecretName(e.target.value)}
              />
            </Field>
          </div>

          <div className="space-y-1">
            <span className="block text-micro font-medium text-fg-muted">Status</span>
            <div className="flex h-8 w-full items-center justify-between rounded-control border border-line bg-surface-2 px-2.5">
              <span className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    editSecretIsActive ? "bg-success-solid" : "bg-fg-disabled"
                  }`}
                />
                <span className="text-micro text-fg-muted">
                  {editSecretIsActive ? "Active" : "Disabled"}
                </span>
              </span>
              <Toggle
                checked={editSecretIsActive}
                onChange={setEditSecretIsActive}
                label="Status"
              />
            </div>
          </div>
        </div>

        {/* Owner Router API Key */}
        <Field
          label="Parent Router API Key (Owner)"
          htmlFor="edit-secret-owner-key"
          hint="Select which router management key owns and administers this AI client key."
        >
          <Select
            id="edit-secret-owner-key"
            value={editSecretApiKeyId}
            onChange={(e) => setEditSecretApiKeyId(e.target.value)}
          >
            <option value="">Unassigned</option>
            {routerApiKeys.map((ak) => (
              <option key={ak.id} value={ak.id}>
                {ak.name} ({ak.displayKey})
              </option>
            ))}
          </Select>
        </Field>

        {/* SECTION: Token Quota Limiter */}
        <Card className="space-y-3 bg-surface-1 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="flex items-center gap-1.5 text-body-sm font-semibold text-fg">
                <Zap className="h-4 w-4 text-brand-400" />
                <span>Token quota limit</span>
              </span>
              <p className="mt-0.5 text-micro text-fg-subtle">
                Enforces maximum cumulative token consumption across all models.
              </p>
            </div>

            {/* Mode Selector */}
            <div className="flex items-center gap-0.5 rounded-control border border-line bg-surface-3 p-0.5">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setEditSecretTokenLimitType("unlimited")}
                className={modeButtonClass(editSecretTokenLimitType === "unlimited")}
              >
                Unlimited
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setEditSecretTokenLimitType("custom")}
                className={modeButtonClass(editSecretTokenLimitType === "custom")}
              >
                Custom limit
              </Button>
            </div>
          </div>

          {editSecretTokenLimitType === "custom" && (
            <div className="space-y-2 pt-1">
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-micro text-fg-subtle">Allocated token limit:</span>
                  {typeof editSecretTokenLimit === "number" && (
                    <span className="font-mono text-micro font-semibold tabular-nums text-brand-300">
                      {editSecretTokenLimit.toLocaleString()} tokens
                    </span>
                  )}
                </div>
                <Input
                  type="number"
                  min={1}
                  required
                  value={editSecretTokenLimit}
                  onChange={(e) =>
                    setEditSecretTokenLimit(e.target.value ? Number(e.target.value) : "")
                  }
                  placeholder="e.g. 1000000"
                  className="font-mono"
                />
              </div>

              {/* Quick Delta Buttons to Add/Subtract Quota */}
              <div>
                <span className="mb-1 block text-micro text-fg-subtle">
                  Quick adjust token quota (add / subtract):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => adjustEditTokenLimit(100000)}
                    className="font-mono text-micro text-success-fg"
                  >
                    +100K
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => adjustEditTokenLimit(500000)}
                    className="font-mono text-micro text-success-fg"
                  >
                    +500K
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => adjustEditTokenLimit(1000000)}
                    className="font-mono text-micro font-semibold text-success-fg"
                  >
                    +1M
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => adjustEditTokenLimit(5000000)}
                    className="font-mono text-micro font-semibold text-success-fg"
                  >
                    +5M
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => adjustEditTokenLimit(-100000)}
                    className="font-mono text-micro text-danger-fg"
                  >
                    -100K
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => adjustEditTokenLimit(-500000)}
                    className="font-mono text-micro text-danger-fg"
                  >
                    -500K
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Current Token Usage & Reset Used Tokens Control */}
          <div className="border-t border-line pt-2">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-micro">
              <span className="text-fg-subtle">Consumed usage:</span>
              <div className="flex items-center gap-2">
                <span className="font-mono font-semibold tabular-nums text-fg">
                  {editSecretUsedTokens.toLocaleString()} tokens
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setEditSecretUsedTokens(0)}
                  className="gap-1 text-micro text-brand-300"
                  title="Reset consumed tokens counter back to 0"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset to 0</span>
                </Button>
              </div>
            </div>
            {editSecretTokenLimitType === "custom" && Number(editSecretTokenLimit) > 0 && (
              <div className="h-1 w-full overflow-hidden rounded-full bg-surface-3">
                <div
                  className={`h-full rounded-full transition-all ${usageTone}`}
                  style={{ width: `${usagePercentage}%` }}
                />
              </div>
            )}
          </div>
        </Card>

        {/* SECTION: Rate Limit (req/min) */}
        <Card className="space-y-3 bg-surface-1 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="flex items-center gap-1.5 text-body-sm font-semibold text-fg">
                <Gauge className="h-4 w-4 text-fg-muted" />
                <span>Rate limit (req/min)</span>
              </span>
              <p className="mt-0.5 text-micro text-fg-subtle">
                Sliding 60-second window maximum request frequency limit.
              </p>
            </div>

            {/* Mode Selector */}
            <div className="flex items-center gap-0.5 rounded-control border border-line bg-surface-3 p-0.5">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRateLimitPreset("unlimited")}
                className={modeButtonClass(editSecretRateLimitType === "unlimited")}
              >
                Unlimited
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditSecretRateLimitType("custom");
                  if (!editSecretRateLimit) setEditSecretRateLimit(60);
                }}
                className={modeButtonClass(editSecretRateLimitType === "custom", "success")}
              >
                Custom limit
              </Button>
            </div>
          </div>

          {editSecretRateLimitType === "custom" && (
            <div className="space-y-2 pt-1">
              <Input
                type="number"
                min={1}
                required
                value={editSecretRateLimit}
                onChange={(e) =>
                  setEditSecretRateLimit(e.target.value ? Number(e.target.value) : "")
                }
                placeholder="e.g. 60"
                className="font-mono"
              />

              {/* Presets */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-micro text-fg-subtle">Presets:</span>
                {[15, 30, 60, 120, 300].map((preset) => (
                  <Button
                    key={preset}
                    variant="secondary"
                    size="sm"
                    onClick={() => setRateLimitPreset(preset)}
                    className={`font-mono text-micro ${
                      editSecretRateLimit === preset
                        ? "border-line-strong font-semibold text-fg"
                        : "text-fg-muted"
                    }`}
                  >
                    {preset}/m
                  </Button>
                ))}
              </div>
            </div>
          )}
        </Card>

        {/* Modal Buttons */}
        <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
          <Button variant="secondary" onClick={() => onClose()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={savingSecretEdit}>
            {savingSecretEdit ? "Saving..." : "Save changes"}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
