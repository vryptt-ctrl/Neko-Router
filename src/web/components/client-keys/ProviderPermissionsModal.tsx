import { RotateCw, ToggleLeft, ToggleRight } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { apiRequest, type ClientKeyItem, type UpstreamKeyItem } from "../../lib/api";
import { isPassThrough } from "./utils";

interface ProviderPermissionsModalProps {
  clientKey: ClientKeyItem;
  upstreams: UpstreamKeyItem[];
  onClose: () => void;
  onRefresh: () => Promise<void> | void;
}

export const ProviderPermissionsModal: React.FC<ProviderPermissionsModalProps> = ({
  clientKey,
  upstreams,
  onClose,
  onRefresh,
}) => {
  // Local working copy: the parent loader refreshes clientKey after each change.
  const [activePermKey, setActivePermKey] = useState(clientKey);
  useEffect(() => setActivePermKey(clientKey), [clientKey]);

  const handleToggleProviderForActiveKey = async (providerId: string) => {
    if (!activePermKey) return;
    const current = activePermKey.allowedProviders || [];
    const willAllow = !current.includes(providerId);
    const targetUpstream = upstreams.find((u) => u.id === providerId);
    const isTargetFollow = targetUpstream
      ? isPassThrough(targetUpstream)
      : providerId === "up_bandelbanget_follow" || providerId === "bb";

    let updated: string[];
    if (willAllow) {
      if (isTargetFollow) {
        // Exclusivity: Pass-through cannot be mixed with normal providers
        updated = [providerId];
      } else {
        // Normal provider: remove any pass-through
        const nonFollow = current.filter((p) => {
          const up = upstreams.find((u) => u.id === p);
          return up ? !isPassThrough(up) : p !== "up_bandelbanget_follow" && p !== "bb";
        });
        updated = [...nonFollow, providerId];
      }
    } else {
      updated = current.filter((p) => p !== providerId);
    }

    setActivePermKey({ ...activePermKey, allowedProviders: updated });

    try {
      await apiRequest(`/api/keys/${activePermKey.id}/toggle-provider`, {
        method: "POST",
        body: JSON.stringify({ providerId, allowed: willAllow }),
      });
      await onRefresh();
    } catch (e) {
      console.error(e);
      onRefresh();
    }
  };

  const handleToggleAllProvidersForActiveKey = async (allowAll: boolean) => {
    if (!activePermKey) return;
    const isPermPassThrough = (activePermKey.allowedProviders || []).some((id) => {
      const up = upstreams.find((u) => u.id === id);
      return up ? isPassThrough(up) : id === "up_bandelbanget_follow" || id === "bb";
    });

    const target = allowAll
      ? isPermPassThrough
        ? upstreams.filter(isPassThrough).map((u) => u.id)
        : upstreams.filter((u) => !isPassThrough(u)).map((u) => u.id)
      : [];

    setActivePermKey({ ...activePermKey, allowedProviders: target });

    try {
      await apiRequest(`/api/keys/${activePermKey.id}`, {
        method: "PATCH",
        body: JSON.stringify({ allowedProviders: target }),
      });
      await onRefresh();
    } catch (e) {
      console.error(e);
    }
  };

  const handleToggleRoundRobinForActiveKey = async () => {
    if (!activePermKey) return;
    const nextVal = !(activePermKey.roundRobinProviders !== false);

    setActivePermKey({ ...activePermKey, roundRobinProviders: nextVal });

    try {
      await apiRequest(`/api/keys/${activePermKey.id}`, {
        method: "PATCH",
        body: JSON.stringify({ roundRobinProviders: nextVal }),
      });
      await onRefresh();
    } catch (e) {
      console.error(e);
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
        className="w-full max-w-lg skeuo-modal rounded-lg p-6 max-h-[88vh] flex flex-col"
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
        <div className="flex items-center space-x-3 pb-3 border-b border-line">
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
          <div>
            <h3 className="text-sm font-bold text-fg">Provider Access: {activePermKey.name}</h3>
            <p className="text-[11px] text-fg-subtle mt-0.5">
              Owned by:{" "}
              <span className="font-semibold text-success-fg">
                {activePermKey.apiKeyName || "Unassigned"}
              </span>
            </p>
          </div>
        </div>

        {/* Quick Actions & Round Robin Toggle */}
        <div className="p-3 my-3 rounded-lg bg-surface-2 border border-line space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-fg">Quick Access Controls</span>
            <div className="flex items-center space-x-1.5">
              <button
                type="button"
                onClick={() => handleToggleAllProvidersForActiveKey(true)}
                className="skeuo-btn px-2.5 py-1 rounded text-[11px] font-medium text-success-fg cursor-pointer"
              >
                Allow All
              </button>
              <button
                type="button"
                onClick={() => handleToggleAllProvidersForActiveKey(false)}
                className="skeuo-btn px-2.5 py-1 rounded text-[11px] font-medium text-danger-fg cursor-pointer"
              >
                Block All (Default)
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-line">
            <div>
              <span className="font-semibold text-fg text-xs flex items-center space-x-1.5">
                <RotateCw className="w-3.5 h-3.5 text-brand-400" />
                <span>Round Robin Providers (Same Model)</span>
              </span>
              <p className="text-[10px] text-fg-subtle mt-0.5">
                When multiple allowed providers have the requested model, rotate requests evenly.
              </p>
            </div>
            <button
              type="button"
              onClick={handleToggleRoundRobinForActiveKey}
              className="p-1 cursor-pointer"
              title="Toggle round-robin routing across providers with same model"
            >
              {activePermKey.roundRobinProviders !== false ? (
                <ToggleRight className="w-6 h-6 text-success-fg" />
              ) : (
                <ToggleLeft className="w-6 h-6 text-fg-subtle" />
              )}
            </button>
          </div>
        </div>

        {/* Providers List with Toggles */}
        <div className="flex-1 overflow-y-auto border border-line rounded-lg p-2 space-y-2 max-h-72">
          {(() => {
            const isPermPassThrough = Boolean(
              activePermKey.isFollowUpstream ||
                (activePermKey.allowedProviders || []).some((id) => {
                  const up = upstreams.find((u) => u.id === id);
                  return up ? isPassThrough(up) : id === "up_bandelbanget_follow" || id === "bb";
                }),
            );
            const displayedPermUpstreams = isPermPassThrough
              ? upstreams.filter(isPassThrough)
              : upstreams;

            return (
              <>
                {isPermPassThrough && (
                  <div className="p-2.5 rounded-lg bg-brand-subtle border border-brand-500 text-xs text-brand-300 flex items-center justify-between mb-2">
                    <div className="flex items-center space-x-2">
                      <span className="w-2 h-2 rounded-full bg-brand animate-pulse shrink-0" />
                      <span>
                        Pass-Through Mode: Non-pass-through providers hidden (cannot be mixed).
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleAllProvidersForActiveKey(false)}
                      className="text-[10px] font-bold text-brand-300 hover:text-brand-300 underline cursor-pointer shrink-0 ml-2"
                    >
                      Reset Mode
                    </button>
                  </div>
                )}
                {displayedPermUpstreams.length === 0 ? (
                  <div className="py-8 text-center text-xs text-fg-subtle">
                    No upstream providers configured in Neko-Router.
                  </div>
                ) : (
                  displayedPermUpstreams.map((u) => {
                    const allowedList = activePermKey.allowedProviders || [];
                    const isAllowed = allowedList.includes(u.id);

                    return (
                      <div
                        key={u.id}
                        className={`p-3 rounded-lg border flex items-center justify-between transition-colors ${isAllowed ? "skeuo-card-subtle border-success-border" : "bg-surface-2 border-line opacity-60"}`}
                      >
                        <div className="min-w-0 flex-1 pr-2">
                          <div className="flex items-center space-x-2">
                            <span className="font-bold text-xs text-fg truncate">{u.name}</span>
                            {(u as any).followUpstream || u.id === "up_bandelbanget_follow" ? (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-brand-subtle text-brand-300 font-bold border border-brand-500 shrink-0">
                                Pass-Through
                              </span>
                            ) : (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-surface-4 text-fg-subtle font-medium border border-line-strong shrink-0">
                                Input Key
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold uppercase tracking-wider ${u.provider === "openai" ? "bg-success-bg text-success-fg border border-success-border" : "bg-warning-bg text-warning-fg border border-warning-border"}`}
                            >
                              {u.provider}
                            </span>
                          </div>
                          <div className="text-[11px] text-fg-subtle font-mono mt-0.5 truncate">
                            {(u as any).followUpstream || u.id === "up_bandelbanget_follow"
                              ? "Direct Pass-Through"
                              : u.baseUrl || "Official API"}
                          </div>
                        </div>

                        <div className="flex items-center space-x-3 shrink-0">
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded ${isAllowed ? "bg-success-bg text-success-fg" : "bg-surface-3 text-fg-subtle"}`}
                          >
                            {isAllowed ? "ALLOWED" : "OFF"}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleToggleProviderForActiveKey(u.id)}
                            className="p-1 cursor-pointer"
                          >
                            {isAllowed ? (
                              <ToggleRight className="w-6 h-6 text-success-fg" />
                            ) : (
                              <ToggleLeft className="w-6 h-6 text-fg-subtle" />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            );
          })()}
        </div>

        {/* Modal Footer */}
        <div className="mt-4 pt-3 border-t border-line flex items-center justify-between text-xs">
          {(() => {
            const isPermPassThrough = Boolean(
              activePermKey.isFollowUpstream ||
                (activePermKey.allowedProviders || []).some((id) => {
                  const up = upstreams.find((u) => u.id === id);
                  return up ? isPassThrough(up) : id === "up_bandelbanget_follow" || id === "bb";
                }),
            );
            const relevantList = isPermPassThrough
              ? upstreams.filter(isPassThrough)
              : upstreams.filter((u) => !isPassThrough(u));
            const allowedInMode = (activePermKey.allowedProviders || []).filter((id) =>
              relevantList.some((u) => u.id === id),
            ).length;

            return (
              <span className="text-fg-subtle text-[11px]">
                {allowedInMode} of {relevantList.length} provider
                {relevantList.length === 1 ? "" : "s"} allowed
              </span>
            );
          })()}
          <button
            type="button"
            onClick={() => onClose()}
            className="skeuo-btn-primary px-4 py-1.5 rounded-md font-semibold text-xs cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
