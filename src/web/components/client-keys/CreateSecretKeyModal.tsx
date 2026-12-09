import { Layers, Shuffle } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { type ApiKeyItem, apiRequest, type UpstreamKeyItem } from "../../lib/api";
import { Badge, Button, Card, Field, IconButton, Input, Select, Toggle } from "../ui";
import { Modal } from "../ui/Modal";
import { generateRandomSecretKey, isPassThrough } from "./utils";

interface CreateSecretKeyModalProps {
  routerApiKeys: ApiKeyItem[];
  upstreams: UpstreamKeyItem[];
  onClose: () => void;
  onCreated: () => Promise<void> | void;
}

export const CreateSecretKeyModal: React.FC<CreateSecretKeyModalProps> = ({
  routerApiKeys,
  upstreams,
  onClose,
  onCreated,
}) => {
  const [selectedApiKeyId, setSelectedApiKeyId] = useState<string>(
    () => routerApiKeys[0]?.id ?? "",
  );
  const [newSecretName, setNewSecretName] = useState("");
  const [newCustomSecretKey, setNewCustomSecretKey] = useState("");
  const [newTokenLimit, setNewTokenLimit] = useState<number | undefined>(undefined);
  const [newRateLimit, setNewRateLimit] = useState<number | undefined>(undefined);
  const [newAllowedProviders, setNewAllowedProviders] = useState<string[]>([]);
  const [newRoundRobinProviders, setNewRoundRobinProviders] = useState(true);
  const [creatingSecret, setCreatingSecret] = useState(false);
  const [secretError, setSecretError] = useState("");

  const handleCreateSecretKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecretError("");
    setCreatingSecret(true);

    const isPassThroughChecked = newAllowedProviders.some((id) => {
      const up = upstreams.find((u) => u.id === id);
      return up ? isPassThrough(up) : id === "up_bandelbanget_follow";
    });

    try {
      await apiRequest("/api/keys", {
        method: "POST",
        body: JSON.stringify({
          name: newSecretName,
          apiKeyId: selectedApiKeyId || undefined,
          customKey: isPassThroughChecked ? undefined : newCustomSecretKey || undefined,
          tokenLimit: newTokenLimit || undefined,
          rateLimit: newRateLimit || undefined,
          allowedProviders: newAllowedProviders,
          roundRobinProviders: newRoundRobinProviders,
          isFollowUpstream: isPassThroughChecked,
        }),
      });
      onClose();
      await onCreated();
    } catch (err: any) {
      setSecretError(err.message || "Failed to create secret key");
    } finally {
      setCreatingSecret(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      ariaLabel="Create AI Proxy Secret Key"
      maxWidth="max-w-lg"
      className="max-h-[92vh]"
    >
      {/* macOS Dot Header: ONLY Red/Yellow/Green dots + title */}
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
        <h3 className="text-sm font-bold text-fg">Create AI Proxy Secret Key</h3>
      </div>

      {secretError && (
        <div className="mb-4 p-2.5 rounded-md bg-danger-bg border border-danger-border text-danger-fg text-xs">
          {secretError}
        </div>
      )}

      <form onSubmit={handleCreateSecretKey} className="space-y-4 text-xs">
        {/* Parent Router API Key Selection */}
        <Field
          label="Parent Router API Key (Owner) *"
          htmlFor="create-secret-owner-key"
          hint="Each secret key is strictly owned by one Router API Key."
        >
          {routerApiKeys.length > 0 ? (
            <Select
              id="create-secret-owner-key"
              value={selectedApiKeyId}
              onChange={(e) => setSelectedApiKeyId(e.target.value)}
            >
              {routerApiKeys.map((ak) => (
                <option key={ak.id} value={ak.id}>
                  {ak.name} ({ak.displayKey})
                </option>
              ))}
            </Select>
          ) : (
            <div className="p-2.5 rounded-md bg-warning-bg border border-warning-border text-warning-fg text-[11px]">
              No Router API Keys exist yet. A "Default API Key" will be created automatically to own
              this secret key.
            </div>
          )}
        </Field>

        <Field label="Key Label / Application Name *" htmlFor="create-secret-name">
          <Input
            id="create-secret-name"
            type="text"
            required
            value={newSecretName}
            onChange={(e) => setNewSecretName(e.target.value)}
            placeholder="e.g. Cursor IDE, Production Bot, Cline Extension"
          />
        </Field>
        {/* Provider Access Selection & Custom Secret Key: Pass-Through Exclusivity */}
        {(() => {
          const isPassThroughChecked = newAllowedProviders.some((id) => {
            const up = upstreams.find((u) => u.id === id);
            return up ? isPassThrough(up) : id === "up_bandelbanget_follow" || id === "bb";
          });
          const displayedUpstreams = isPassThroughChecked
            ? upstreams.filter(isPassThrough)
            : upstreams;

          return (
            <>
              {!isPassThroughChecked && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="create-secret-custom-key" className="font-medium text-fg-muted">
                      Custom Secret Key String (optional)
                    </label>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setNewCustomSecretKey(generateRandomSecretKey())}
                      className="h-auto gap-1 px-0 py-0 font-mono text-[11px] text-warning-fg hover:bg-transparent hover:text-warning-fg"
                      title="Generate random sk-neko- key"
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>Random sk-neko-</span>
                    </Button>
                  </div>
                  <div className="relative">
                    <Input
                      id="create-secret-custom-key"
                      type="text"
                      value={newCustomSecretKey}
                      onChange={(e) => setNewCustomSecretKey(e.target.value)}
                      placeholder="Leave blank to auto-generate sk-neko-..."
                      className="pr-9 font-mono"
                    />
                    {newCustomSecretKey && (
                      <IconButton
                        label="Clear"
                        icon={<span aria-hidden="true">✕</span>}
                        variant="ghost"
                        size="sm"
                        onClick={() => setNewCustomSecretKey("")}
                        className="absolute right-2.5 top-1/2 h-auto w-auto -translate-y-1/2 p-0 text-xs text-fg-subtle hover:text-fg"
                      />
                    )}
                  </div>
                  <p className="mt-1 text-[10px] text-fg-subtle">
                    All Secret Keys are formatted with{" "}
                    <code className="font-mono text-warning-fg font-semibold">sk-neko-</code> prefix
                    automatically.
                  </p>
                </div>
              )}

              {/* Provider Access Selection: DEFAULT OFF ALL PROVIDERS */}
              <Card className="p-3.5 rounded-lg bg-surface-2 space-y-2.5 shadow-none">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-fg flex items-center space-x-1.5">
                      <Layers className="w-4 h-4 text-brand-400" />
                      <span>Allowed Providers (Default: OFF All)</span>
                    </span>
                    <p className="text-[10px] text-fg-subtle mt-0.5">
                      {isPassThroughChecked
                        ? "Pass-Through active: Non-pass-through providers hidden (cannot be mixed)."
                        : "Select which upstream AI providers this secret key can access."}
                    </p>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        if (isPassThroughChecked) {
                          setNewAllowedProviders(upstreams.filter(isPassThrough).map((u) => u.id));
                        } else {
                          setNewAllowedProviders(
                            upstreams.filter((u) => !isPassThrough(u)).map((u) => u.id),
                          );
                        }
                      }}
                      className="h-auto rounded px-2 py-0.5 text-[10px] font-semibold text-brand-300"
                    >
                      Allow All
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setNewAllowedProviders([])}
                      className="h-auto rounded px-2 py-0.5 text-[10px] font-semibold text-fg-muted"
                    >
                      Block All
                    </Button>
                  </div>
                </div>

                {isPassThroughChecked && (
                  <div className="p-2.5 rounded-lg bg-brand-subtle border border-brand-500 text-xs text-brand-300 flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <span className="w-2 h-2 rounded-full bg-brand animate-pulse shrink-0" />
                      <span>
                        Pass-Through Mode: Non-pass-through providers hidden (cannot be mixed).
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setNewAllowedProviders([])}
                      className="ml-2 h-auto shrink-0 gap-0 px-0 py-0 text-[10px] font-bold text-brand-300 underline hover:bg-transparent hover:text-brand-300"
                    >
                      Reset / Select Normal
                    </Button>
                  </div>
                )}

                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {displayedUpstreams.length === 0 ? (
                    <p className="text-[11px] text-fg-subtle py-2 text-center">
                      No upstream providers configured yet.
                    </p>
                  ) : (
                    displayedUpstreams.map((u) => {
                      const isChecked = newAllowedProviders.includes(u.id);
                      const isFollow = isPassThrough(u);
                      return (
                        <label
                          key={u.id}
                          className={`flex items-center justify-between p-2 rounded-md border text-xs cursor-pointer transition-colors ${isChecked ? "bg-success-bg border-success-border text-fg" : "bg-surface-3 border-line text-fg-subtle"}`}
                        >
                          <div className="flex items-center space-x-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                const isTargetFollow = isPassThrough(u);
                                if (isChecked) {
                                  setNewAllowedProviders(
                                    newAllowedProviders.filter((id) => id !== u.id),
                                  );
                                } else {
                                  if (isTargetFollow) {
                                    setNewCustomSecretKey("");
                                    setNewAllowedProviders([u.id]);
                                  } else {
                                    const nonFollow = newAllowedProviders.filter((id) => {
                                      const up = upstreams.find((x) => x.id === id);
                                      return up
                                        ? !isPassThrough(up)
                                        : id !== "up_bandelbanget_follow" && id !== "bb";
                                    });
                                    setNewAllowedProviders([...nonFollow, u.id]);
                                  }
                                }
                              }}
                              className="rounded text-brand-400 focus:ring-ring"
                            />
                            <span className="font-semibold truncate">{u.name}</span>
                            {isFollow ? (
                              <Badge
                                tone="brand"
                                className="shrink-0 px-1.5 py-0.2 text-[10px] font-bold"
                              >
                                Pass-Through
                              </Badge>
                            ) : (
                              <Badge
                                tone="neutral"
                                className="shrink-0 bg-surface-4 px-1.5 py-0.2 text-[10px] font-medium"
                              >
                                Input Key
                              </Badge>
                            )}
                            <span className="text-[10px] uppercase font-bold text-fg-subtle shrink-0">
                              ({u.provider})
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-fg-subtle truncate max-w-[140px]">
                            {isFollow ? "Direct Pass-Through" : u.baseUrl || "Official API"}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>

                {/* Round Robin across providers with same model */}
                <div className="pt-2 border-t border-line flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-fg text-xs">
                      Round Robin Providers (Same Model)
                    </span>
                    <p className="text-[10px] text-fg-subtle">
                      When multiple allowed providers have the requested model, rotate requests
                      evenly.
                    </p>
                  </div>
                  <Toggle
                    checked={newRoundRobinProviders}
                    onChange={setNewRoundRobinProviders}
                    label="Round Robin Providers (Same Model)"
                  />
                </div>
              </Card>
            </>
          );
        })()}

        {/* Limits & Quotas */}
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Token Quota Limit (optional)"
            htmlFor="create-secret-token-limit"
            hint="Max tokens allowed before 429 error."
          >
            <Input
              id="create-secret-token-limit"
              type="number"
              min={1}
              value={newTokenLimit ?? ""}
              onChange={(e) =>
                setNewTokenLimit(e.target.value ? Number(e.target.value) : undefined)
              }
              placeholder="e.g. 500000"
              className="font-mono"
            />
          </Field>

          <Field
            label="Rate Limit (req/min)"
            htmlFor="create-secret-rate-limit"
            hint="Sliding window rate limit in req/min."
          >
            <Input
              id="create-secret-rate-limit"
              type="number"
              min={1}
              value={newRateLimit ?? ""}
              onChange={(e) => setNewRateLimit(e.target.value ? Number(e.target.value) : undefined)}
              placeholder="e.g. 60"
              className="font-mono"
            />
          </Field>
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
            loading={creatingSecret}
            className="h-auto px-4 py-2 text-xs font-semibold"
          >
            {creatingSecret ? "Generating..." : "Generate Secret Key"}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
