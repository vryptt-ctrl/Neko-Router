// Pure lookup/filter helpers for the upstream provider views.

import type { UpstreamKeyItem } from "../../lib/api";
import type { ProviderPreset } from "./presets";

/** BandelBanget template upstreams (follow or input-key mode). */
export function isBandelBanget(u: UpstreamKeyItem): boolean {
  return (
    Boolean(u.followUpstream) ||
    u.id === "up_bandelbanget_follow" ||
    u.id === "up_bandelbanget_input" ||
    u.name.toLowerCase() === "bandelbanget"
  );
}

/** OAuth preset upstreams (Antigravity, GitHub Copilot, OpenAI Codex). */
export function isOAuthUpstream(u: UpstreamKeyItem): boolean {
  const name = (u.name || "").toLowerCase();
  const url = (u.baseUrl || "").toLowerCase();
  const id = (u.id || "").toLowerCase();
  return (
    name.includes("copilot") ||
    url.includes("githubcopilot.com") ||
    id.includes("copilot") ||
    name.includes("antigravity") ||
    url.includes("cloudcode-pa.googleapis.com") ||
    id.includes("antigravity") ||
    name.includes("codex") ||
    url.includes("chatgpt.com/backend-api/codex") ||
    id.includes("codex")
  );
}

function matchesQuery(u: UpstreamKeyItem, query: string): boolean {
  return (
    u.name.toLowerCase().includes(query) ||
    u.provider.toLowerCase().includes(query) ||
    Boolean(u.baseUrl?.toLowerCase().includes(query))
  );
}

/**
 * Custom providers for the card grid: excludes BandelBanget and OAuth
 * providers so they appear only in their dedicated sections.
 */
export function filterCustomUpstreams(
  upstreams: UpstreamKeyItem[],
  query: string,
): UpstreamKeyItem[] {
  return upstreams.filter((u) => {
    if (isBandelBanget(u) || isOAuthUpstream(u)) return false;
    if (!query) return true;
    return matchesQuery(u, query);
  });
}

/** All upstreams for the table view, narrowed by the search query. */
export function filterTableUpstreams(
  upstreams: UpstreamKeyItem[],
  query: string,
): UpstreamKeyItem[] {
  if (!query) return upstreams;
  return upstreams.filter((u) => matchesQuery(u, query));
}

/** Finds the upstream represented by a provider preset card. */
export function findUpstreamForPreset(
  upstreams: UpstreamKeyItem[],
  preset: ProviderPreset,
): UpstreamKeyItem | undefined {
  return upstreams.find((u) => {
    if (preset.id === "bandelbanget-follow") {
      return Boolean(u.followUpstream) || u.id === "up_bandelbanget_follow";
    }
    if (preset.id === "bandelbanget-input") {
      return (
        !u.followUpstream &&
        (u.id === "up_bandelbanget_input" ||
          u.name.toLowerCase() === "bandelbanget" ||
          u.name.toLowerCase() === "bandelbanget (input key)")
      );
    }
    if (preset.domainMatch && u.baseUrl?.toLowerCase().includes(preset.domainMatch)) {
      return true;
    }
    return u.name.toLowerCase().includes(preset.id);
  });
}

interface ClientKeyLike {
  allowedProviders?: string | string[] | null;
}

/** Client keys whose provider permissions route through a pass-through upstream. */
export function getLinkedClientKeys<T extends ClientKeyLike>(
  clientKeys: T[],
  upstreamId?: string,
): T[] {
  return clientKeys.filter((ck) => {
    if (!ck.allowedProviders) return false;
    try {
      const list =
        typeof ck.allowedProviders === "string"
          ? JSON.parse(ck.allowedProviders)
          : ck.allowedProviders;
      if (Array.isArray(list)) {
        return (
          list.includes("up_bandelbanget_follow") ||
          (upstreamId && list.includes(upstreamId)) ||
          list.includes("bb")
        );
      }
    } catch (_e) {}
    return false;
  });
}

export interface CurrentPresetFlags {
  isCurrentCopilotPreset: boolean;
  isCurrentAntigravityPreset: boolean;
  isCurrentCodexPreset: boolean;
}

/** Which OAuth provider (if any) the provider form is currently editing. */
export function getCurrentPresetFlags(
  activePreset: ProviderPreset | null,
  alias: string,
  baseUrl: string,
): CurrentPresetFlags {
  const name = alias.toLowerCase();
  const url = baseUrl || "";
  return {
    isCurrentCopilotPreset:
      activePreset?.id === "github-copilot" ||
      name.includes("copilot") ||
      Boolean(url.includes("githubcopilot.com")),
    isCurrentAntigravityPreset:
      activePreset?.id === "antigravity" ||
      name.includes("antigravity") ||
      Boolean(url.includes("cloudcode-pa.googleapis.com")),
    isCurrentCodexPreset:
      activePreset?.id === "openai-codex" ||
      name.includes("codex") ||
      Boolean(url.includes("chatgpt.com/backend-api/codex")),
  };
}
