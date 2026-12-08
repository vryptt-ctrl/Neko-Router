import { desc, eq, sql } from "drizzle-orm";
import { Elysia, t } from "elysia";
import { db } from "../../db";
import { apiKeys, clientKeys, usageStats } from "../../db/schema";
import { authMiddleware } from "../../middleware/auth";
import { generateKeyString, getFollowUpstreamIds } from "./helpers";

export const keysCrudRoutes = new Elysia({ prefix: "/api/keys" })
  .use(authMiddleware)
  .onBeforeHandle(({ isAdmin, apiKey, set }) => {
    if (!isAdmin && !apiKey) {
      set.status = 401;
      return { error: "Unauthorized access to Secret Keys" };
    }
  })
  .get("/", () => {
    const list = db
      .select({
        id: clientKeys.id,
        apiKeyId: clientKeys.apiKeyId,
        apiKeyName: apiKeys.name,
        name: clientKeys.name,
        key: clientKeys.key,
        isActive: clientKeys.isActive,
        rateLimit: clientKeys.rateLimit,
        tokenLimit: clientKeys.tokenLimit,
        usedTokens: clientKeys.usedTokens,
        allowedProviders: clientKeys.allowedProviders,
        roundRobinProviders: clientKeys.roundRobinProviders,
        isFollowUpstream: clientKeys.isFollowUpstream,
        createdAt: clientKeys.createdAt,
        lastUsedAt: clientKeys.lastUsedAt,
        totalRequests: sql<number>`(SELECT coalesce(sum(${usageStats.requests}), 0) FROM ${usageStats} WHERE ${usageStats.clientKeyId} = ${clientKeys.id})`,
        totalTokens: sql<number>`(SELECT coalesce(sum(${usageStats.totalTokens}), 0) FROM ${usageStats} WHERE ${usageStats.clientKeyId} = ${clientKeys.id})`,
      })
      .from(clientKeys)
      .leftJoin(apiKeys, eq(clientKeys.apiKeyId, apiKeys.id))
      .orderBy(desc(clientKeys.createdAt))
      .all();

    return {
      keys: list.map((k) => {
        let allowedList: string[] = [];
        try {
          if (k.allowedProviders) allowedList = JSON.parse(k.allowedProviders);
        } catch (_e) {}

        // Filter ghost non-upstream IDs like "openai"
        allowedList = (Array.isArray(allowedList) ? allowedList : []).filter((p) => p !== "openai");

        return {
          ...k,
          apiKeyId: k.apiKeyId || null,
          apiKeyName: k.apiKeyName || "Unassigned",
          allowedProviders: allowedList,
          roundRobinProviders: k.roundRobinProviders !== 0,
          isFollowUpstream: Boolean(k.isFollowUpstream),
          displayKey: k.key.length > 14 ? `${k.key.slice(0, 10)}...${k.key.slice(-4)}` : k.key,
        };
      }),
    };
  })
  .post(
    "/",
    ({ body, set }) => {
      const {
        name,
        apiKeyId,
        customKey,
        tokenLimit,
        rateLimit,
        allowedProviders,
        roundRobinProviders,
        isFollowUpstream,
      } = body;

      const id = `ck_${crypto.randomUUID().replace(/-/g, "")}`;
      let keyStr: string;

      const followIds = getFollowUpstreamIds();
      let allowedArr = (Array.isArray(allowedProviders) ? allowedProviders : []).filter(
        (p) => p !== "openai",
      );
      const hasFollow = allowedArr.some((p) => followIds.has(p));
      const isFollow = Boolean(isFollowUpstream) || hasFollow;

      if (isFollow) {
        // Exclusivity: Pass-through cannot be mixed with normal providers
        allowedArr = allowedArr.filter((p: string) => followIds.has(p));
        if (allowedArr.length === 0) {
          const firstFollow = Array.from(followIds)[0] || "up_bandelbanget_follow";
          allowedArr = [firstFollow];
        }

        // Follow Upstream mode: Key is NOT randomly generated with sk-neko- prefix
        // Uses default BB key or valid BB key pass-through
        if (customKey && customKey.trim().length > 0) {
          keyStr = customKey.trim();
        } else {
          // Check if bb-default is taken, if so use bb-default-<id-slice>
          const existingDefault = db
            .select()
            .from(clientKeys)
            .where(eq(clientKeys.key, "bb-default"))
            .get();
          keyStr = existingDefault ? `bb-default-${id.slice(3, 8)}` : "bb-default";
        }
      } else {
        allowedArr = allowedArr.filter((p: string) => !followIds.has(p));
        keyStr = generateKeyString(customKey);
      }

      // Check duplicate
      const existing = db.select().from(clientKeys).where(eq(clientKeys.key, keyStr)).get();

      if (existing) {
        set.status = 400;
        return { error: "API Key already exists" };
      }

      let assignedApiKeyId = apiKeyId;
      if (assignedApiKeyId) {
        const parentKey = db.select().from(apiKeys).where(eq(apiKeys.id, assignedApiKeyId)).get();
        if (!parentKey) {
          set.status = 400;
          return { error: "Specified Router API Key not found" };
        }
      } else {
        // Assign to first existing API Key, or create default API Key if none exists
        const firstApiKey = db.select().from(apiKeys).limit(1).get();
        if (firstApiKey) {
          assignedApiKeyId = firstApiKey.id;
        } else {
          const defaultId = `ak_${crypto.randomUUID().replace(/-/g, "")}`;
          const randomSuffix = Array.from(crypto.getRandomValues(new Uint8Array(20)))
            .map((b) => b.toString(36))
            .join("")
            .slice(0, 24);
          db.insert(apiKeys)
            .values({
              id: defaultId,
              name: "Default API Key",
              key: `nr-api-${randomSuffix}`,
              description: "Default Router Integration Key",
              isActive: 1,
              createdAt: Date.now(),
              lastUsedAt: null,
            })
            .run();
          assignedApiKeyId = defaultId;
        }
      }

      const now = Date.now();

      db.insert(clientKeys)
        .values({
          id,
          apiKeyId: assignedApiKeyId,
          name: name.trim(),
          key: keyStr,
          isActive: 1,
          rateLimit: rateLimit ?? null,
          tokenLimit: tokenLimit && tokenLimit > 0 ? tokenLimit : null,
          usedTokens: 0,
          allowedProviders: JSON.stringify(allowedArr),
          roundRobinProviders: roundRobinProviders !== false ? 1 : 0,
          isFollowUpstream: isFollow ? 1 : 0,
          createdAt: now,
          lastUsedAt: null,
        })
        .run();

      const parentKeyRecord = db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.id, assignedApiKeyId))
        .get();

      return {
        success: true,
        key: {
          id,
          apiKeyId: assignedApiKeyId,
          apiKeyName: parentKeyRecord?.name || "Default API Key",
          name: name.trim(),
          key: keyStr,
          isActive: 1,
          rateLimit: rateLimit ?? null,
          tokenLimit: tokenLimit && tokenLimit > 0 ? tokenLimit : null,
          usedTokens: 0,
          allowedProviders: allowedArr,
          roundRobinProviders: roundRobinProviders !== false,
          isFollowUpstream: isFollow,
          createdAt: now,
        },
      };
    },
    {
      body: t.Object({
        name: t.String({ minLength: 1 }),
        apiKeyId: t.Optional(t.String()),
        customKey: t.Optional(t.String()),
        tokenLimit: t.Optional(t.Nullable(t.Number())),
        rateLimit: t.Optional(t.Nullable(t.Number())),
        allowedProviders: t.Optional(t.Array(t.String())),
        roundRobinProviders: t.Optional(t.Boolean()),
        isFollowUpstream: t.Optional(t.Boolean()),
      }),
    },
  )
  .patch(
    "/:id",
    ({ params: { id }, body, set }) => {
      const existing = db.select().from(clientKeys).where(eq(clientKeys.id, id)).get();

      if (!existing) {
        set.status = 404;
        return { error: "Key not found" };
      }

      const updateData: Partial<typeof clientKeys.$inferInsert> = {};
      if (body.name !== undefined) updateData.name = body.name.trim();
      if (body.apiKeyId !== undefined) {
        if (body.apiKeyId) {
          const parent = db.select().from(apiKeys).where(eq(apiKeys.id, body.apiKeyId)).get();
          if (!parent) {
            set.status = 400;
            return { error: "Parent Router API Key not found" };
          }
          updateData.apiKeyId = body.apiKeyId;
        } else {
          updateData.apiKeyId = null;
        }
      }
      if (body.isActive !== undefined) updateData.isActive = body.isActive ? 1 : 0;
      if (body.rateLimit !== undefined) {
        updateData.rateLimit =
          body.rateLimit !== null && body.rateLimit > 0 ? Math.floor(body.rateLimit) : null;
      }
      if (body.tokenLimit !== undefined) {
        updateData.tokenLimit =
          body.tokenLimit !== null && body.tokenLimit > 0 ? Math.floor(body.tokenLimit) : null;
      }
      if (body.adjustTokenLimit !== undefined) {
        const currentLimit = existing.tokenLimit || 0;
        const newLimit = currentLimit + body.adjustTokenLimit;
        updateData.tokenLimit = newLimit > 0 ? Math.floor(newLimit) : null;
      }
      if (body.allowedProviders !== undefined) {
        const followIds = getFollowUpstreamIds();
        let arr = (Array.isArray(body.allowedProviders) ? body.allowedProviders : []).filter(
          (p) => p !== "openai",
        );
        const hasFollow = arr.some((p) => followIds.has(p));
        if (hasFollow) {
          arr = arr.filter((p: string) => followIds.has(p));
          updateData.isFollowUpstream = 1;
        } else {
          arr = arr.filter((p: string) => !followIds.has(p));
          updateData.isFollowUpstream = 0;
        }
        updateData.allowedProviders = JSON.stringify(arr);
      }
      if (body.roundRobinProviders !== undefined) {
        updateData.roundRobinProviders = body.roundRobinProviders ? 1 : 0;
      }
      if (body.resetUsedTokens === true) {
        updateData.usedTokens = 0;
      } else if (body.usedTokens !== undefined) {
        updateData.usedTokens = Math.max(0, Math.floor(body.usedTokens));
      } else if (body.adjustTokens !== undefined) {
        updateData.usedTokens = Math.max(
          0,
          Math.floor((existing.usedTokens || 0) + body.adjustTokens),
        );
      }

      db.update(clientKeys).set(updateData).where(eq(clientKeys.id, id)).run();

      const updated = db.select().from(clientKeys).where(eq(clientKeys.id, id)).get();

      return { success: true, key: updated };
    },
    {
      body: t.Object({
        name: t.Optional(t.String()),
        apiKeyId: t.Optional(t.Nullable(t.String())),
        isActive: t.Optional(t.Boolean()),
        tokenLimit: t.Optional(t.Nullable(t.Number())),
        rateLimit: t.Optional(t.Nullable(t.Number())),
        adjustTokenLimit: t.Optional(t.Number()),
        usedTokens: t.Optional(t.Number()),
        adjustTokens: t.Optional(t.Number()),
        resetUsedTokens: t.Optional(t.Boolean()),
        allowedProviders: t.Optional(t.Array(t.String())),
        roundRobinProviders: t.Optional(t.Boolean()),
      }),
    },
  )
  .delete("/:id", ({ params: { id }, set }) => {
    const existing = db.select().from(clientKeys).where(eq(clientKeys.id, id)).get();

    if (!existing) {
      set.status = 404;
      return { error: "Key not found" };
    }

    db.delete(clientKeys).where(eq(clientKeys.id, id)).run();
    return { success: true };
  });
