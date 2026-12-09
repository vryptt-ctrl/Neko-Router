import { Layers, Shuffle, ToggleLeft, ToggleRight } from "lucide-react";
import type React from "react";
import { useState } from "react";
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
          <div>
            <label
              htmlFor="create-secret-owner-key"
              className="block font-medium text-fg-muted mb-1"
            >
              Parent Router API Key (Owner) *
            </label>
            {routerApiKeys.length > 0 ? (
              <select
                id="create-secret-owner-key"
                value={selectedApiKeyId}
                onChange={(e) => setSelectedApiKeyId(e.target.value)}
                className="w-full px-3 py-2 rounded-md skeuo-inset text-fg focus:outline-none focus:ring-1 focus:ring-ring"
              >
                {routerApiKeys.map((ak) => (
                  <option key={ak.id} value={ak.id}>
                    {ak.name} ({ak.displayKey})
                  </option>
                ))}
              </select>
            ) : (
              <div className="p-2.5 rounded-md bg-warning-bg border border-warning-border text-warning-fg text-[11px]">
                No Router API Keys exist yet. A "Default API Key" will be created automatically to
                own this secret key.
              </div>
            )}
            <p className="mt-1 text-[10px] text-fg-subtle">
              Each secret key is strictly owned by one Router API Key.
            </p>
          </div>

          <div>
            <label htmlFor="create-secret-name" className="block font-medium text-fg-muted mb-1">
              Key Label / Application Name *
            </label>
            <input
              id="create-secret-name"
              type="text"
              required
              value={newSecretName}
              onChange={(e) => setNewSecretName(e.target.value)}
              placeholder="e.g. Cursor IDE, Production Bot, Cline Extension"
              className="w-full px-3 py-2 rounded-md skeuo-inset text-fg focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>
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
                      <label
                        htmlFor="create-secret-custom-key"
                        className="font-medium text-fg-muted"
                      >
                        Custom Secret Key String (optional)
                      </label>
                      <button
                        type="button"
                        onClick={() => setNewCustomSecretKey(generateRandomSecretKey())}
                        className="text-[11px] font-mono text-warning-fg hover:text-warning-fg flex items-center space-x-1 cursor-pointer transition-colors"
                        title="Generate random sk-neko- key"
                      >
                        <Shuffle className="w-3 h-3" />
                        <span>Random sk-neko-</span>
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="create-secret-custom-key"
                        type="text"
                        value={newCustomSecretKey}
                        onChange={(e) => setNewCustomSecretKey(e.target.value)}
                        placeholder="Leave blank to auto-generate sk-neko-..."
                        className="w-full px-3 py-2 rounded-md skeuo-inset font-mono text-fg focus:outline-none focus:ring-1 focus:ring-ring pr-9"
                      />
                      {newCustomSecretKey && (
                        <button
                          type="button"
                          onClick={() => setNewCustomSecretKey("")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg text-xs cursor-pointer"
                          title="Clear"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-[10px] text-fg-subtle">
                      All Secret Keys are formatted with{" "}
                      <code className="font-mono text-warning-fg font-semibold">sk-neko-</code>{" "}
                      prefix automatically.
                    </p>
                  </div>
                )}

                {/* Provider Access Selection: DEFAULT OFF ALL PROVIDERS */}
                <div className="p-3.5 rounded-lg border border-line bg-surface-2 space-y-2.5">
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
                      <button
                        type="button"
                        onClick={() => {
                          if (isPassThroughChecked) {
                            setNewAllowedProviders(
                              upstreams.filter(isPassThrough).map((u) => u.id),
                            );
                          } else {
                            setNewAllowedProviders(
                              upstreams.filter((u) => !isPassThrough(u)).map((u) => u.id),
                            );
                          }
                        }}
                        className="text-[10px] font-semibold px-2 py-0.5 rounded skeuo-btn text-brand-300 cursor-pointer"
                      >
                        Allow All
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewAllowedProviders([])}
                        className="text-[10px] font-semibold px-2 py-0.5 rounded skeuo-btn text-fg-muted cursor-pointer"
                      >
                        Block All
                      </button>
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
                      <button
                        type="button"
                        onClick={() => setNewAllowedProviders([])}
                        className="text-[10px] font-bold text-brand-300 hover:text-brand-300 underline cursor-pointer shrink-0 ml-2"
                      >
                        Reset / Select Normal
                      </button>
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
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-brand-subtle text-brand-300 font-bold border border-brand-500 shrink-0">
                                  Pass-Through
                                </span>
                              ) : (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-surface-4 text-fg-subtle font-medium border border-line-strong shrink-0">
                                  Input Key
                                </span>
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
                    <button
                      type="button"
                      onClick={() => setNewRoundRobinProviders(!newRoundRobinProviders)}
                      className="p-1 cursor-pointer"
                    >
                      {newRoundRobinProviders ? (
                        <ToggleRight className="w-5 h-5 text-success-fg" />
                      ) : (
                        <ToggleLeft className="w-5 h-5 text-fg-subtle" />
                      )}
                    </button>
                  </div>
                </div>
              </>
            );
          })()}

          {/* Limits & Quotas */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="create-secret-token-limit"
                className="block font-medium text-fg-muted mb-1"
              >
                Token Quota Limit (optional)
              </label>
              <input
                id="create-secret-token-limit"
                type="number"
                min={1}
                value={newTokenLimit ?? ""}
                onChange={(e) =>
                  setNewTokenLimit(e.target.value ? Number(e.target.value) : undefined)
                }
                placeholder="e.g. 500000"
                className="w-full px-3 py-2 rounded-md skeuo-inset font-mono text-fg focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <p className="mt-1 text-[10px] text-fg-subtle">
                Max tokens allowed before 429 error.
              </p>
            </div>

            <div>
              <label
                htmlFor="create-secret-rate-limit"
                className="block font-medium text-fg-muted mb-1"
              >
                Rate Limit (req/min)
              </label>
              <input
                id="create-secret-rate-limit"
                type="number"
                min={1}
                value={newRateLimit ?? ""}
                onChange={(e) =>
                  setNewRateLimit(e.target.value ? Number(e.target.value) : undefined)
                }
                placeholder="e.g. 60"
                className="w-full px-3 py-2 rounded-md skeuo-inset font-mono text-fg focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <p className="mt-1 text-[10px] text-fg-subtle">
                Sliding window rate limit in req/min.
              </p>
            </div>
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
              disabled={creatingSecret}
              className="skeuo-btn-primary px-4 py-2 rounded-md text-xs font-semibold cursor-pointer"
            >
              {creatingSecret ? "Generating..." : "Generate Secret Key"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
