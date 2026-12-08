import { desc, eq } from "drizzle-orm";
import { Elysia, t } from "elysia";
import { db } from "../../db";
import { upstreamKeys } from "../../db/schema";
import { authMiddleware } from "../../middleware/auth";
import { fetchBandelBangetLiveModels } from "../../services/bandelbanget";
import {
  parseUpstreamKeyEntries,
  parseUpstreamModels,
  type UpstreamKeyEntry,
} from "../../services/router";
import { generateRandomAlias, maskKey, parseRawKeysInput } from "../../services/upstream-utils";

// Upstream provider CRUD.
export const upstreamCrudRoutes = new Elysia({ prefix: "/api/upstreams" })
  .use(authMiddleware)
  .onBeforeHandle(({ isAdmin, apiKey, set }) => {
    if (!isAdmin && !apiKey) {
      set.status = 401;
      return { error: "Unauthorized access to upstream keys" };
    }
  })
  .get("/", async () => {
    const list = db.select().from(upstreamKeys).orderBy(desc(upstreamKeys.createdAt)).all();

    const upstreams = await Promise.all(
      list.map(async (item) => {
        const isFollow = Boolean((item as any).followUpstream);
        const entries = isFollow ? [] : parseUpstreamKeyEntries(item.apiKeys, item.apiKey);
        const activeEntries = entries.filter((e) => e.isActive);
        let models = parseUpstreamModels(item.models);

        // Fetch live models dynamically from BandelBanget upstream if empty
        if (
          models.length === 0 &&
          (item.baseUrl?.includes("bandelbanget.xyz") ||
            item.name.toLowerCase().includes("bandelbanget") ||
            item.id === "up_bandelbanget_input" ||
            isFollow)
        ) {
          try {
            const live = await fetchBandelBangetLiveModels();
            if (live.length > 0) {
              models = live.map((m) => ({
                id: m.id,
                name: m.name || m.id,
                enabled: Boolean(m.enabled),
              }));
              try {
                db.update(upstreamKeys)
                  .set({ models: JSON.stringify(models) })
                  .where(eq(upstreamKeys.id, item.id))
                  .run();
              } catch (_e) {}
            }
          } catch (_e) {}
        }

        const enabledCount = models.filter((m) => m.enabled).length;

        return {
          id: item.id,
          provider: item.provider as "openai" | "anthropic",
          name: item.name,
          prefix: item.prefix || null,
          baseUrl: item.baseUrl || null,
          isActive: item.isActive,
          roundRobin: (item as any).roundRobin !== 0,
          weight: item.weight,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          apiKey: isFollow ? "" : activeEntries[0]?.key || entries[0]?.key || item.apiKey || "",
          apiKeys: entries.map((e) => e.key),
          keyEntries: entries.map((e) => ({
            id: e.id,
            name: e.name,
            maskedKey: maskKey(e.key),
            isActive: e.isActive,
            createdAt: e.createdAt,
          })),
          totalKeysCount: entries.length,
          activeKeysCount: activeEntries.length,
          maskedKey: isFollow
            ? ""
            : maskKey(activeEntries[0]?.key || entries[0]?.key || item.apiKey || ""),
          maskedKeys: entries.map((e) => maskKey(e.key)),
          models,
          totalModelsCount: models.length,
          enabledModelsCount: enabledCount,
          followUpstream: isFollow,
        };
      }),
    );

    return { upstreams };
  })
  .get("/:id", ({ params: { id }, set }) => {
    const item = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

    if (!item) {
      set.status = 404;
      return { error: "Upstream key not found" };
    }

    const isFollow = Boolean((item as any).followUpstream);
    const entries = isFollow ? [] : parseUpstreamKeyEntries(item.apiKeys, item.apiKey);
    const activeEntries = entries.filter((e) => e.isActive);
    const models = parseUpstreamModels(item.models);

    return {
      upstream: {
        id: item.id,
        provider: item.provider,
        name: item.name,
        prefix: item.prefix || null,
        baseUrl: item.baseUrl || null,
        isActive: item.isActive,
        roundRobin: (item as any).roundRobin !== 0,
        weight: item.weight,
        followUpstream: isFollow,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        apiKey: isFollow ? "" : activeEntries[0]?.key || entries[0]?.key || item.apiKey || "",
        apiKeys: entries.map((e) => e.key),
        keyEntries: entries,
        totalKeysCount: entries.length,
        activeKeysCount: activeEntries.length,
        models,
      },
    };
  })
  .post(
    "/",
    async ({ body, set }) => {
      const {
        provider,
        name,
        prefix,
        apiKey,
        apiKeys,
        keyEntries,
        rawKeys,
        baseUrl,
        weight,
        roundRobin,
        models,
      } = body;

      // Extract and normalize keys list
      let normalizedEntries: UpstreamKeyEntry[] = [];
      if (Array.isArray(keyEntries) && keyEntries.length > 0) {
        normalizedEntries = keyEntries
          .filter((k: any) => k && typeof k.key === "string" && k.key.trim().length > 0)
          .map((k: any, idx: number) => ({
            id: k.id || `key_${Date.now()}_${idx}`,
            name: k.name?.trim() || `API Key #${idx + 1}`,
            key: k.key.trim(),
            isActive: k.isActive !== false,
            createdAt: Date.now(),
            refreshToken: typeof k.refreshToken === "string" ? k.refreshToken : undefined,
            expiresAt: typeof k.expiresAt === "number" ? k.expiresAt : undefined,
          }));
      } else if (rawKeys && rawKeys.trim().length > 0) {
        const parsed = parseRawKeysInput(rawKeys, "API Key", 1);
        normalizedEntries = parsed.map((p, idx) => ({
          id: `key_${Date.now()}_${idx}`,
          name: p.name,
          key: p.key,
          isActive: true,
          createdAt: Date.now(),
        }));
      } else if (Array.isArray(apiKeys) && apiKeys.length > 0) {
        normalizedEntries = apiKeys
          .map((k: any) => String(k).trim())
          .filter((k) => k.length > 0)
          .map((k, idx) => ({
            id: `key_${Date.now()}_${idx}`,
            name: `API Key #${idx + 1}`,
            key: k,
            isActive: true,
            createdAt: Date.now(),
          }));
      } else if (apiKey && apiKey.trim().length > 0) {
        normalizedEntries = apiKey
          .split(/[\n,]+/)
          .map((k: string) => k.trim())
          .filter((k) => k.length > 0)
          .map((k, idx) => ({
            id: `key_${Date.now()}_${idx}`,
            name: `API Key #${idx + 1}`,
            key: k,
            isActive: true,
            createdAt: Date.now(),
          }));
      }

      const isFollowUp = Boolean((body as any).followUpstream);
      if (normalizedEntries.length === 0) {
        if (isFollowUp) {
          normalizedEntries = [];
        } else {
          set.status = 400;
          return { error: "At least one API Key must be provided" };
        }
      }

      const id =
        (body as any).id &&
        typeof (body as any).id === "string" &&
        (body as any).id.trim().length > 0
          ? (body as any).id.trim()
          : `up_${crypto.randomUUID().replace(/-/g, "")}`;
      const now = Date.now();
      const firstActive = normalizedEntries.find((k) => k.isActive);

      let initialModels = models;
      if (
        (!initialModels || !Array.isArray(initialModels) || initialModels.length === 0) &&
        !isFollowUp
      ) {
        if (
          baseUrl?.includes("bandelbanget.xyz") ||
          name?.toLowerCase().includes("bandelbanget") ||
          id === "up_bandelbanget_input"
        ) {
          try {
            initialModels = await fetchBandelBangetLiveModels();
          } catch (_e) {
            initialModels = [];
          }
        }
      }

      db.insert(upstreamKeys)
        .values({
          id,
          provider,
          name: name?.trim() || generateRandomAlias(),
          prefix: prefix ? prefix.trim() : null,
          apiKey: isFollowUp ? "" : firstActive ? firstActive.key : normalizedEntries[0]?.key || "",
          apiKeys: JSON.stringify(normalizedEntries),
          models: initialModels ? JSON.stringify(initialModels) : JSON.stringify([]),
          baseUrl: baseUrl?.trim() || null,
          isActive: 1,
          roundRobin: isFollowUp ? 0 : roundRobin !== false ? 1 : 0,
          weight: weight ?? 1,
          followUpstream: isFollowUp ? 1 : 0,
          createdAt: now,
          updatedAt: now,
        })
        .run();

      return {
        success: true,
        upstream: {
          id,
          provider,
          name: name?.trim() || generateRandomAlias(),
          prefix: prefix ? prefix.trim() : null,
          apiKey: isFollowUp ? "" : firstActive ? firstActive.key : normalizedEntries[0]?.key || "",
          apiKeys: normalizedEntries.map((e) => e.key),
          keyEntries: normalizedEntries,
          baseUrl: baseUrl?.trim() || null,
          isActive: 1,
          roundRobin: isFollowUp ? false : roundRobin !== false,
          weight: weight ?? 1,
          followUpstream: Boolean(isFollowUp),
        },
      };
    },
    {
      body: t.Object({
        provider: t.Union([t.Literal("openai"), t.Literal("anthropic")]),
        name: t.String(),
        prefix: t.Optional(t.Nullable(t.String())),
        apiKey: t.Optional(t.String()),
        apiKeys: t.Optional(t.Array(t.String())),
        rawKeys: t.Optional(t.String()),
        keyEntries: t.Optional(
          t.Array(
            t.Object({
              id: t.Optional(t.String()),
              name: t.Optional(t.String()),
              key: t.String(),
              isActive: t.Optional(t.Boolean()),
            }),
          ),
        ),
        baseUrl: t.Optional(t.String()),
        weight: t.Optional(t.Number()),
        roundRobin: t.Optional(t.Boolean()),
        followUpstream: t.Optional(t.Boolean()),
        models: t.Optional(
          t.Array(
            t.Object({
              id: t.String(),
              name: t.Optional(t.String()),
              enabled: t.Boolean(),
            }),
          ),
        ),
      }),
    },
  )
  .patch(
    "/:id",
    ({ params: { id }, body, set }) => {
      const existing = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

      if (!existing) {
        set.status = 404;
        return { error: "Upstream not found" };
      }

      const updateData: Partial<typeof upstreamKeys.$inferInsert> = {
        updatedAt: Date.now(),
      };

      if (body.name !== undefined) updateData.name = body.name.trim();
      if (body.prefix !== undefined) updateData.prefix = body.prefix ? body.prefix.trim() : null;
      if (body.provider !== undefined) updateData.provider = body.provider;
      if (body.baseUrl !== undefined) updateData.baseUrl = body.baseUrl?.trim() || null;
      if (body.isActive !== undefined) updateData.isActive = body.isActive ? 1 : 0;
      if (body.roundRobin !== undefined) updateData.roundRobin = body.roundRobin ? 1 : 0;
      if (body.weight !== undefined) updateData.weight = Math.max(1, body.weight);
      if (body.followUpstream !== undefined)
        updateData.followUpstream = body.followUpstream ? 1 : 0;

      // Multiple keys update - gracefully merge if key is omitted
      if (body.keyEntries !== undefined) {
        const existingEntries = parseUpstreamKeyEntries(existing.apiKeys, existing.apiKey);
        const existingMap = new Map(existingEntries.map((e) => [e.id, e]));

        const normalized: UpstreamKeyEntry[] = [];
        for (let idx = 0; idx < body.keyEntries.length; idx++) {
          const item = body.keyEntries[idx];
          if (!item) continue;
          const existingEntry = item.id ? existingMap.get(item.id) : undefined;
          const actualKey =
            item.key && typeof item.key === "string" && item.key.trim().length > 0
              ? item.key.trim()
              : existingEntry?.key;

          if (!actualKey) continue;

          normalized.push({
            id: item.id || `key_${Date.now()}_${idx}`,
            name: item.name?.trim() || existingEntry?.name || `API Key #${idx + 1}`,
            key: actualKey,
            isActive:
              item.isActive !== undefined
                ? item.isActive
                : existingEntry
                  ? existingEntry.isActive
                  : true,
            createdAt: (item as any).createdAt || existingEntry?.createdAt || Date.now(),
            refreshToken: (item as any).refreshToken || existingEntry?.refreshToken || undefined,
            expiresAt: (item as any).expiresAt || existingEntry?.expiresAt || undefined,
          });
        }
        if (normalized.length > 0) {
          updateData.apiKeys = JSON.stringify(normalized);
          const firstActive = normalized.find((k) => k.isActive);
          updateData.apiKey = firstActive ? firstActive.key : normalized[0]!.key;
        }
      } else if (body.rawKeys !== undefined && body.rawKeys.trim().length > 0) {
        const parsed = parseRawKeysInput(body.rawKeys, "API Key", 1);
        if (parsed.length > 0) {
          const normalized = parsed.map((p, idx) => ({
            id: `key_${Date.now()}_${idx}`,
            name: p.name,
            key: p.key,
            isActive: true,
            createdAt: Date.now(),
          }));
          updateData.apiKeys = JSON.stringify(normalized);
          updateData.apiKey = normalized[0]!.key;
        }
      } else if (body.apiKeys !== undefined) {
        const cleaned = body.apiKeys.map((k: any) => String(k).trim()).filter((k) => k.length > 0);
        if (cleaned.length > 0) {
          const normalized = cleaned.map((k, idx) => ({
            id: `key_${Date.now()}_${idx}`,
            name: `API Key #${idx + 1}`,
            key: k,
            isActive: true,
            createdAt: Date.now(),
          }));
          updateData.apiKeys = JSON.stringify(normalized);
          updateData.apiKey = cleaned[0]!;
        }
      } else if (body.apiKey !== undefined && body.apiKey.trim().length > 0) {
        const cleaned = body.apiKey
          .split(/[\n,]+/)
          .map((k: string) => k.trim())
          .filter((k) => k.length > 0);
        if (cleaned.length > 0) {
          const normalized = cleaned.map((k, idx) => ({
            id: `key_${Date.now()}_${idx}`,
            name: `API Key #${idx + 1}`,
            key: k,
            isActive: true,
            createdAt: Date.now(),
          }));
          updateData.apiKeys = JSON.stringify(normalized);
          updateData.apiKey = cleaned[0]!;
        }
      }

      // Models update
      if (body.models !== undefined) {
        updateData.models = JSON.stringify(body.models);
      }

      db.update(upstreamKeys).set(updateData).where(eq(upstreamKeys.id, id)).run();

      return { success: true };
    },
    {
      body: t.Object({
        provider: t.Optional(t.Union([t.Literal("openai"), t.Literal("anthropic")])),
        name: t.Optional(t.String()),
        prefix: t.Optional(t.Nullable(t.String())),
        apiKey: t.Optional(t.String()),
        apiKeys: t.Optional(t.Array(t.String())),
        rawKeys: t.Optional(t.String()),
        keyEntries: t.Optional(
          t.Array(
            t.Object({
              id: t.Optional(t.String()),
              name: t.Optional(t.String()),
              key: t.Optional(t.String()),
              isActive: t.Optional(t.Boolean()),
            }),
          ),
        ),
        baseUrl: t.Optional(t.Nullable(t.String())),
        isActive: t.Optional(t.Boolean()),
        roundRobin: t.Optional(t.Boolean()),
        weight: t.Optional(t.Number()),
        followUpstream: t.Optional(t.Boolean()),
        models: t.Optional(
          t.Array(
            t.Object({
              id: t.String(),
              name: t.Optional(t.String()),
              enabled: t.Boolean(),
            }),
          ),
        ),
      }),
    },
  )
  .delete("/:id", ({ params: { id }, set }) => {
    const existing = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

    if (!existing) {
      set.status = 404;
      return { error: "Upstream key not found" };
    }

    db.delete(upstreamKeys).where(eq(upstreamKeys.id, id)).run();
    return { success: true };
  });
