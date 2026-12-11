import { Layers, Shuffle } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { Badge, Button, Card, Field, IconButton, Input, Select, Toggle } from "../../components/ui";
import { Modal } from "../../components/ui/Modal";
import { type ApiKeyItem, apiRequest, type UpstreamKeyItem } from "../../lib/api";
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
    <Modal open onClose={onClose} title="Create AI proxy secret key" maxWidth="max-w-lg">
      {secretError && (
        <div className="mb-4 rounded-control border border-danger-border bg-surface-1 px-3 py-2 text-meta text-danger-fg">
          {secretError}
        </div>
      )}

      <form onSubmit={handleCreateSecretKey} className="space-y-4">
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
            <div className="rounded-control border border-warning-border bg-surface-1 px-3 py-2 text-micro text-warning-fg">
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
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="create-secret-custom-key"
                      className="block text-micro font-medium text-fg-muted"
                    >
                      Custom secret key string (optional)
                    </label>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setNewCustomSecretKey(generateRandomSecretKey())}
                      className="gap-1 font-mono text-micro text-fg-subtle hover:text-fg"
                      title="Generate random sk-neko- key"
                    >
                      <Shuffle className="h-3 w-3" />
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
                        className="absolute right-1 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg"
                      />
                    )}
                  </div>
                  <p className="text-micro text-fg-subtle">
                    All secret keys are formatted with{" "}
                    <code className="font-mono font-semibold text-fg-muted">sk-neko-</code> prefix
                    automatically.
                  </p>
                </div>
              )}

              {/* Provider Access Selection: DEFAULT OFF ALL PROVIDERS */}
              <Card className="space-y-3 bg-surface-1 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="flex items-center gap-1.5 text-body-sm font-semibold text-fg">
                      <Layers className="h-4 w-4 text-brand-400" />
                      <span>Allowed providers</span>
                      <Badge tone="neutral">Default: off</Badge>
                    </span>
                    <p className="mt-0.5 text-micro text-fg-subtle">
                      {isPassThroughChecked
                        ? "Pass-through active: non-pass-through providers hidden (cannot be mixed)."
                        : "Select which upstream AI providers this secret key can access."}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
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
                    >
                      Allow all
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setNewAllowedProviders([])}
                    >
                      Block all
                    </Button>
                  </div>
                </div>

                {isPassThroughChecked && (
                  <div className="flex items-center justify-between gap-2 rounded-control border border-brand-500 bg-surface-2 px-3 py-2 text-micro text-fg-muted">
                    <div className="flex items-center gap-2">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                      <span>
                        Pass-through mode: non-pass-through providers hidden (cannot be mixed).
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setNewAllowedProviders([])}
                      className="shrink-0 text-micro text-brand-300 underline hover:text-brand-300"
                    >
                      Reset / select normal
                    </Button>
                  </div>
                )}

                <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                  {displayedUpstreams.length === 0 ? (
                    <p className="py-2 text-center text-micro text-fg-subtle">
                      No upstream providers configured yet.
                    </p>
                  ) : (
                    displayedUpstreams.map((u) => {
                      const isChecked = newAllowedProviders.includes(u.id);
                      const isFollow = isPassThrough(u);
                      return (
                        <label
                          key={u.id}
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-control border px-2.5 py-2 text-meta transition-colors ${
                            isChecked
                              ? "border-brand-500 bg-brand-subtle text-fg"
                              : "border-line bg-surface-2 text-fg-muted hover:border-line-strong"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2">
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
                              className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-line-input accent-brand-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                            />
                            <span className="truncate font-medium">{u.name}</span>
                            {isFollow ? (
                              <Badge tone="brand" className="shrink-0">
                                Pass-through
                              </Badge>
                            ) : (
                              <Badge tone="neutral" className="shrink-0">
                                Input key
                              </Badge>
                            )}
                            <span className="shrink-0 text-micro uppercase tracking-wider text-fg-subtle">
                              {u.provider}
                            </span>
                          </div>
                          <span className="max-w-36 shrink-0 truncate font-mono text-micro text-fg-subtle">
                            {isFollow ? "Direct pass-through" : u.baseUrl || "Official API"}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>

                {/* Round Robin across providers with same model */}
                <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
                  <div className="min-w-0">
                    <span className="text-body-sm font-semibold text-fg">
                      Round robin providers (same model)
                    </span>
                    <p className="text-micro text-fg-subtle">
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field
            label="Token quota limit (optional)"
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
            label="Rate limit (req/min)"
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

        <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
          <Button variant="secondary" onClick={() => onClose()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={creatingSecret}>
            {creatingSecret ? "Generating..." : "Generate secret key"}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
