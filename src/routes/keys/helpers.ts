import { eq } from "drizzle-orm";
import { db } from "../../db";
import { upstreamKeys } from "../../db/schema";

export function getFollowUpstreamIds(): Set<string> {
  const rows = db
    .select({ id: upstreamKeys.id })
    .from(upstreamKeys)
    .where(eq(upstreamKeys.followUpstream, 1))
    .all();
  const set = new Set(rows.map((r) => r.id));
  set.add("up_bandelbanget_follow");
  set.add("bb");
  return set;
}

export function generateKeyString(custom?: string): string {
  if (custom && custom.trim().length > 0) {
    const trimmed = custom.trim();
    if (trimmed.startsWith("sk-neko-")) return trimmed;
    if (trimmed.startsWith("sk-")) {
      return `sk-neko-${trimmed.slice(3)}`;
    }
    return `sk-neko-${trimmed}`;
  }
  const random = Array.from(crypto.getRandomValues(new Uint8Array(20)))
    .map((b) => b.toString(36))
    .join("")
    .slice(0, 28);
  return `sk-neko-${random}`;
}
