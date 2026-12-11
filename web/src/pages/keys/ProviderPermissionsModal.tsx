import { RotateCw } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { Badge, Button, EmptyState, Toggle } from "../../components/ui";
import { Modal } from "../../components/ui/Modal";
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

  const isActivePermPassThrough = Boolean(
    activePermKey.isFollowUpstream ||
      (activePermKey.allowedProviders || []).some((id) => {
        const up = upstreams.find((u) => u.id === id);
        return up ? isPassThrough(up) : id === "up_bandelbanget_follow" || id === "bb";
      }),
  );
  const relevantPermUpstreams = isActivePermPassThrough
    ? upstreams.filter(isPassThrough)
    : upstreams.filter((u) => !isPassThrough(u));
  const allowedInMode = (activePermKey.allowedProviders || []).filter((id) =>
    relevantPermUpstreams.some((u) => u.id === id),
  ).length;

  return (
    <Modal
      open
      onClose={onClose}
      title="Provider access"
      maxWidth="max-w-lg"
      className="flex max-h-[88vh] flex-col overflow-hidden"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-meta text-fg-subtle">
        <span className="truncate font-medium text-fg">{activePermKey.name}</span>
        <span>
          Owned by{" "}
          <span className="font-medium text-fg-muted">
            {activePermKey.apiKeyName || "Unassigned"}
          </span>
        </span>
      </div>

      {/* Quick Actions & Round Robin Toggle */}
      <div className="mb-3 space-y-3 rounded-card border border-line bg-surface-1 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-body-sm font-semibold text-fg">Quick access controls</span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleToggleAllProvidersForActiveKey(true)}
              className="text-success-fg"
            >
              Allow all
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleToggleAllProvidersForActiveKey(false)}
              className="text-danger-fg"
            >
              Block all
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
          <div className="min-w-0">
            <span className="flex items-center gap-1.5 text-body-sm font-semibold text-fg">
              <RotateCw className="h-3.5 w-3.5 text-brand-400" />
              <span>Round robin providers (same model)</span>
            </span>
            <p className="mt-0.5 text-micro text-fg-subtle">
              When multiple allowed providers have the requested model, rotate requests evenly.
            </p>
          </div>
          <Toggle
            checked={activePermKey.roundRobinProviders !== false}
            onChange={handleToggleRoundRobinForActiveKey}
            label="Toggle round-robin routing across providers with same model"
          />
        </div>
      </div>

      {/* Providers List with Toggles */}
      <div className="max-h-72 flex-1 divide-y divide-line-subtle overflow-y-auto rounded-card border border-line">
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
                <div className="flex items-center justify-between gap-2 bg-surface-2 px-3 py-2 text-micro text-fg-muted">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                    <span className="truncate">
                      Pass-through mode: non-pass-through providers hidden (cannot be mixed).
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleToggleAllProvidersForActiveKey(false)}
                    className="shrink-0 text-micro text-brand-300 underline hover:text-brand-300"
                  >
                    Reset mode
                  </Button>
                </div>
              )}
              {displayedPermUpstreams.length === 0 ? (
                <EmptyState
                  className="py-8"
                  title="No upstream providers configured in Neko-Router."
                />
              ) : (
                displayedPermUpstreams.map((u) => {
                  const allowedList = activePermKey.allowedProviders || [];
                  const isAllowed = allowedList.includes(u.id);
                  const isFollow = (u as any).followUpstream || u.id === "up_bandelbanget_follow";

                  return (
                    <div
                      key={u.id}
                      className={`flex items-center justify-between gap-3 px-3 py-2.5 transition-colors ${
                        isAllowed ? "bg-surface-2" : "bg-surface-1"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-body-sm font-medium text-fg">
                            {u.name}
                          </span>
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
                        <div className="mt-0.5 truncate font-mono text-micro text-fg-subtle">
                          {isFollow ? "Direct pass-through" : u.baseUrl || "Official API"}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5">
                        <span className="flex items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full ${
                              isAllowed ? "bg-success-solid" : "bg-fg-disabled"
                            }`}
                          />
                          <span className="w-11 text-micro text-fg-muted">
                            {isAllowed ? "Allowed" : "Off"}
                          </span>
                        </span>
                        <Toggle
                          checked={isAllowed}
                          onChange={() => handleToggleProviderForActiveKey(u.id)}
                          label={`${isAllowed ? "Disallow" : "Allow"} ${u.name}`}
                        />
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
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
        <span className="text-meta text-fg-subtle">
          {allowedInMode} of {relevantPermUpstreams.length} provider
          {relevantPermUpstreams.length === 1 ? "" : "s"} allowed
        </span>
        <Button variant="primary" onClick={() => onClose()}>
          Done
        </Button>
      </div>
    </Modal>
  );
};
