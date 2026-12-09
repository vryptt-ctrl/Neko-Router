import { eq } from "drizzle-orm";
import { t } from "elysia";
import { db } from "../../../db";
import { upstreamKeys } from "../../../db/schema";
import { getApiKeyForUpstream, parseUpstreamKeyEntries } from "../../../services/router";
import { maskKey, testSingleKey } from "../../../services/upstream-utils";
import { upstreamKeysBase } from "./base";

// Connection tests: whole provider, single key, all keys, ad-hoc key.
export const upstreamKeyTestRoutes = upstreamKeysBase
  .post("/:id/test", async ({ params: { id }, set }) => {
    const upstream = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

    if (!upstream) {
      set.status = 404;
      return { success: false, error: "Upstream not found" };
    }

    const key = getApiKeyForUpstream(upstream);
    if (!key) {
      set.status = 400;
      return { success: false, error: "No API key configured or active for this upstream" };
    }

    const result = await testSingleKey(
      upstream.provider as "openai" | "anthropic",
      upstream.baseUrl,
      key,
    );
    return result;
  })
  .post("/:id/keys/:keyId/test", async ({ params: { id, keyId }, set }) => {
    const upstream = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

    if (!upstream) {
      set.status = 404;
      return { success: false, error: "Upstream not found" };
    }

    const entries = parseUpstreamKeyEntries(upstream.apiKeys, upstream.apiKey);
    const target = entries.find((e) => e.id === keyId);
    if (!target) {
      set.status = 404;
      return { success: false, error: "Key not found in pool" };
    }

    const res = await testSingleKey(
      upstream.provider as "openai" | "anthropic",
      upstream.baseUrl,
      target.key,
    );

    return {
      keyId,
      keyName: target.name,
      ...res,
    };
  })
  .post("/:id/test-all", async ({ params: { id }, set }) => {
    const upstream = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

    if (!upstream) {
      set.status = 404;
      return { success: false, error: "Upstream not found" };
    }

    const entries = parseUpstreamKeyEntries(upstream.apiKeys, upstream.apiKey);
    const results = [];

    for (const entry of entries) {
      const res = await testSingleKey(
        upstream.provider as "openai" | "anthropic",
        upstream.baseUrl,
        entry.key,
      );
      results.push({
        id: entry.id,
        name: entry.name,
        maskedKey: maskKey(entry.key),
        isActive: entry.isActive,
        ...res,
      });
    }

    return {
      success: results.some((r) => r.success),
      results,
    };
  })
  .post(
    "/test-key",
    async ({ body }) => {
      const { provider, baseUrl, apiKey } = body;
      const res = await testSingleKey(provider, baseUrl || null, apiKey);
      return res;
    },
    {
      body: t.Object({
        provider: t.Union([t.Literal("openai"), t.Literal("anthropic")]),
        baseUrl: t.Optional(t.Nullable(t.String())),
        apiKey: t.String(),
      }),
    },
  );
