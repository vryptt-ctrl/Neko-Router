import type { UpstreamKeyItem } from "../../lib/api";

export function generateRandomSecretKey(): string {
  const random = Array.from(crypto.getRandomValues(new Uint8Array(20)))
    .map((b) => b.toString(36))
    .join("")
    .slice(0, 28);
  return `sk-neko-${random}`;
}

export function generateRandomApiKey(): string {
  const random = Array.from(crypto.getRandomValues(new Uint8Array(20)))
    .map((b) => b.toString(36))
    .join("")
    .slice(0, 24);
  return `nr-api-${random}`;
}

export function isPassThrough(u: UpstreamKeyItem | any): boolean {
  return Boolean(u?.followUpstream || u?.id === "up_bandelbanget_follow");
}
