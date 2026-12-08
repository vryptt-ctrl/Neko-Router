import { eq } from "drizzle-orm";
import { Elysia, t } from "elysia";
import { db } from "../../db";
import { upstreamKeys } from "../../db/schema";
import { authMiddleware } from "../../middleware/auth";
import {
  getApiKeyForUpstream,
  parseUpstreamKeyEntries,
  type UpstreamKeyEntry,
} from "../../services/router";
import { maskKey, parseRawKeysInput, testSingleKey } from "../../services/upstream-utils";

// Upstream key-pool management and connection testing.
export const upstreamKeyRoutes = new Elysia({ prefix: "/api/upstreams" })
  .use(authMiddleware)
  .onBeforeHandle(({ isAdmin, apiKey, set }) => {
    if (!isAdmin && !apiKey) {
      set.status = 401;
      return { error: "Unauthorized access to upstream keys" };
    }
  })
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
  .post(
    "/:id/keys",
    ({ params: { id }, body, set }) => {
      const upstream = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

      if (!upstream) {
        set.status = 404;
        return { success: false, error: "Upstream not found" };
      }

      if ((upstream as any).followUpstream) {
        set.status = 400;
        return {
          success: false,
          error: "Follow Upstream is a zero-key pass-through provider and cannot accept API keys.",
        };
      }

      const existingEntries = parseUpstreamKeyEntries(upstream.apiKeys, upstream.apiKey);
      const newEntries: UpstreamKeyEntry[] = [];
      const now = Date.now();

      // Support single key
      if (body.key && body.key.trim().length > 0) {
        newEntries.push({
          id: `key_${now}_${Math.floor(Math.random() * 1000)}`,
          name: body.name?.trim() || `API Key #${existingEntries.length + 1}`,
          key: body.key.trim(),
          isActive: body.isActive !== false,
          createdAt: now,
        });
      }

      // Support multiple keys array
      if (Array.isArray(body.keys) && body.keys.length > 0) {
        body.keys.forEach((k: string, idx: number) => {
          const trimmed = String(k).trim();
          if (trimmed.length > 0) {
            newEntries.push({
              id: `key_${now}_${idx}_${Math.floor(Math.random() * 1000)}`,
              name: body.name
                ? `${body.name.trim()} #${idx + 1}`
                : `API Key #${existingEntries.length + newEntries.length + 1}`,
              key: trimmed,
              isActive: body.isActive !== false,
              createdAt: now,
            });
          }
        });
      }

      // Support raw text keys
      if (body.rawKeys && body.rawKeys.trim().length > 0) {
        const parsed = parseRawKeysInput(
          body.rawKeys,
          body.name?.trim() || "API Key",
          existingEntries.length + 1,
        );
        parsed.forEach((p, idx) => {
          newEntries.push({
            id: `key_${now}_${idx}_${Math.floor(Math.random() * 1000)}`,
            name: p.name,
            key: p.key,
            isActive: body.isActive !== false,
            createdAt: now,
          });
        });
      }

      // Support keyEntries array
      if (Array.isArray(body.keyEntries) && body.keyEntries.length > 0) {
        body.keyEntries.forEach((entry: any, idx: number) => {
          if (entry && typeof entry.key === "string" && entry.key.trim().length > 0) {
            newEntries.push({
              id: entry.id || `key_${now}_${idx}_${Math.floor(Math.random() * 1000)}`,
              name:
                entry.name?.trim() || `API Key #${existingEntries.length + newEntries.length + 1}`,
              key: entry.key.trim(),
              isActive: entry.isActive !== false,
              createdAt: now,
            });
          }
        });
      }

      if (newEntries.length === 0) {
        set.status = 400;
        return { success: false, error: "No valid keys provided to add" };
      }

      const merged = [...existingEntries, ...newEntries];
      const firstActive = merged.find((k) => k.isActive);

      db.update(upstreamKeys)
        .set({
          apiKey: firstActive ? firstActive.key : merged[0]!.key,
          apiKeys: JSON.stringify(merged),
          updatedAt: now,
        })
        .where(eq(upstreamKeys.id, id))
        .run();

      return {
        success: true,
        addedCount: newEntries.length,
        totalKeysCount: merged.length,
        activeKeysCount: merged.filter((k) => k.isActive).length,
        keyEntries: merged.map((e) => ({
          id: e.id,
          name: e.name,
          maskedKey: maskKey(e.key),
          isActive: e.isActive,
          createdAt: e.createdAt,
        })),
      };
    },
    {
      body: t.Object({
        key: t.Optional(t.String()),
        name: t.Optional(t.String()),
        isActive: t.Optional(t.Boolean()),
        keys: t.Optional(t.Array(t.String())),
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
      }),
    },
  )
  .post(
    "/:id/keys/import",
    ({ params: { id }, body, set }) => {
      const upstream = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

      if (!upstream) {
        set.status = 404;
        return { success: false, error: "Upstream not found" };
      }

      if ((upstream as any).followUpstream) {
        set.status = 400;
        return {
          success: false,
          error: "Follow Upstream is a zero-key pass-through provider and cannot accept API keys.",
        };
      }

      const existingEntries = parseUpstreamKeyEntries(upstream.apiKeys, upstream.apiKey);
      const existingKeySet = new Set(existingEntries.map((e) => e.key));
      const seenBatchKeySet = new Set<string>();

      const defaultActive = body.defaultActive !== false;
      const skipDuplicates = body.skipDuplicates !== false;
      const namePrefix = body.namePrefix?.trim() || "API Key";
      const now = Date.now();

      const candidateEntries: Array<{ name: string; key: string; isActive?: boolean }> = [];

      // 1. From rawKeys text
      if (body.rawKeys && body.rawKeys.trim().length > 0) {
        const parsed = parseRawKeysInput(body.rawKeys, namePrefix, existingEntries.length + 1);
        candidateEntries.push(...parsed.map((p) => ({ ...p, isActive: defaultActive })));
      }

      // 2. From keys array
      if (Array.isArray(body.keys) && body.keys.length > 0) {
        body.keys.forEach((k: string) => {
          const trimmed = String(k).trim();
          if (trimmed.length > 0) {
            candidateEntries.push({
              name: `${namePrefix} #${existingEntries.length + candidateEntries.length + 1}`,
              key: trimmed,
              isActive: defaultActive,
            });
          }
        });
      }

      // 3. From keyEntries array
      if (Array.isArray(body.keyEntries) && body.keyEntries.length > 0) {
        body.keyEntries.forEach((item: any) => {
          if (item && typeof item.key === "string" && item.key.trim().length > 0) {
            candidateEntries.push({
              name:
                item.name?.trim() ||
                `${namePrefix} #${existingEntries.length + candidateEntries.length + 1}`,
              key: item.key.trim(),
              isActive: item.isActive !== undefined ? item.isActive : defaultActive,
            });
          }
        });
      }

      if (candidateEntries.length === 0) {
        set.status = 400;
        return { success: false, error: "No valid API keys detected in import payload" };
      }

      const toAdd: UpstreamKeyEntry[] = [];
      let duplicatesSkipped = 0;

      for (let i = 0; i < candidateEntries.length; i++) {
        const candidate = candidateEntries[i]!;
        if (skipDuplicates) {
          if (existingKeySet.has(candidate.key) || seenBatchKeySet.has(candidate.key)) {
            duplicatesSkipped++;
            continue;
          }
        }
        seenBatchKeySet.add(candidate.key);
        toAdd.push({
          id: `key_${now}_${i}_${Math.floor(100 + Math.random() * 900)}`,
          name: candidate.name,
          key: candidate.key,
          isActive: candidate.isActive !== false,
          createdAt: now,
        });
      }

      if (toAdd.length === 0) {
        return {
          success: true,
          importedCount: 0,
          duplicatesSkipped,
          message: "All provided keys already exist in the connection pool.",
          totalKeysCount: existingEntries.length,
          activeKeysCount: existingEntries.filter((k) => k.isActive).length,
          keyEntries: existingEntries.map((e) => ({
            id: e.id,
            name: e.name,
            maskedKey: maskKey(e.key),
            isActive: e.isActive,
            createdAt: e.createdAt,
          })),
        };
      }

      const merged = [...existingEntries, ...toAdd];
      const firstActive = merged.find((k) => k.isActive);

      db.update(upstreamKeys)
        .set({
          apiKey: firstActive ? firstActive.key : merged[0]!.key,
          apiKeys: JSON.stringify(merged),
          updatedAt: now,
        })
        .where(eq(upstreamKeys.id, id))
        .run();

      return {
        success: true,
        importedCount: toAdd.length,
        duplicatesSkipped,
        message: `Successfully imported ${toAdd.length} key${toAdd.length > 1 ? "s" : ""}${duplicatesSkipped > 0 ? ` (${duplicatesSkipped} duplicates skipped)` : ""}`,
        totalKeysCount: merged.length,
        activeKeysCount: merged.filter((k) => k.isActive).length,
        keyEntries: merged.map((e) => ({
          id: e.id,
          name: e.name,
          maskedKey: maskKey(e.key),
          isActive: e.isActive,
          createdAt: e.createdAt,
        })),
      };
    },
    {
      body: t.Object({
        rawKeys: t.Optional(t.String()),
        keys: t.Optional(t.Array(t.String())),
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
        namePrefix: t.Optional(t.String()),
        defaultActive: t.Optional(t.Boolean()),
        skipDuplicates: t.Optional(t.Boolean()),
      }),
    },
  )
  .delete("/:id/keys/:keyId", ({ params: { id, keyId }, set }) => {
    const upstream = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

    if (!upstream) {
      set.status = 404;
      return { success: false, error: "Upstream not found" };
    }

    const entries = parseUpstreamKeyEntries(upstream.apiKeys, upstream.apiKey);
    const targetIndex = entries.findIndex((e) => e.id === keyId);
    if (targetIndex === -1) {
      set.status = 404;
      return { success: false, error: "Key not found in pool" };
    }

    const remaining = entries.filter((e) => e.id !== keyId);
    const firstActive = remaining.find((e) => e.isActive);

    db.update(upstreamKeys)
      .set({
        apiKey: firstActive ? firstActive.key : remaining[0]?.key || "",
        apiKeys: JSON.stringify(remaining),
        updatedAt: Date.now(),
      })
      .where(eq(upstreamKeys.id, id))
      .run();

    return {
      success: true,
      message: "Key deleted successfully",
      totalKeysCount: remaining.length,
      activeKeysCount: remaining.filter((e) => e.isActive).length,
      keyEntries: remaining.map((e) => ({
        id: e.id,
        name: e.name,
        maskedKey: maskKey(e.key),
        isActive: e.isActive,
        createdAt: e.createdAt,
      })),
    };
  })
  .post(
    "/:id/keys/delete-batch",
    ({ params: { id }, body, set }) => {
      const upstream = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

      if (!upstream) {
        set.status = 404;
        return { success: false, error: "Upstream not found" };
      }

      const keyIdsToDelete = new Set(Array.isArray(body.keyIds) ? body.keyIds : []);
      if (keyIdsToDelete.size === 0) {
        set.status = 400;
        return { success: false, error: "No key IDs specified for deletion" };
      }

      const entries = parseUpstreamKeyEntries(upstream.apiKeys, upstream.apiKey);
      const remaining = entries.filter((e) => !keyIdsToDelete.has(e.id));
      const deletedCount = entries.length - remaining.length;
      const firstActive = remaining.find((e) => e.isActive);

      db.update(upstreamKeys)
        .set({
          apiKey: firstActive ? firstActive.key : remaining[0]?.key || "",
          apiKeys: JSON.stringify(remaining),
          updatedAt: Date.now(),
        })
        .where(eq(upstreamKeys.id, id))
        .run();

      return {
        success: true,
        deletedCount,
        message: `Successfully deleted ${deletedCount} key(s)`,
        totalKeysCount: remaining.length,
        activeKeysCount: remaining.filter((e) => e.isActive).length,
        keyEntries: remaining.map((e) => ({
          id: e.id,
          name: e.name,
          maskedKey: maskKey(e.key),
          isActive: e.isActive,
          createdAt: e.createdAt,
        })),
      };
    },
    {
      body: t.Object({
        keyIds: t.Array(t.String()),
      }),
    },
  )
  .post(
    "/:id/keys/toggle-all",
    ({ params: { id }, body, set }) => {
      const upstream = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

      if (!upstream) {
        set.status = 404;
        return { success: false, error: "Upstream not found" };
      }

      let entries = parseUpstreamKeyEntries(upstream.apiKeys, upstream.apiKey);
      if (body.enableAll) {
        entries = entries.map((e) => ({ ...e, isActive: true }));
      } else if (body.disableAll) {
        entries = entries.map((e) => ({ ...e, isActive: false }));
      }

      const firstActive = entries.find((e) => e.isActive);

      db.update(upstreamKeys)
        .set({
          apiKey: firstActive ? firstActive.key : entries[0]!.key,
          apiKeys: JSON.stringify(entries),
          updatedAt: Date.now(),
        })
        .where(eq(upstreamKeys.id, id))
        .run();

      return {
        success: true,
        totalKeysCount: entries.length,
        activeKeysCount: entries.filter((e) => e.isActive).length,
        keyEntries: entries.map((e) => ({
          id: e.id,
          name: e.name,
          maskedKey: maskKey(e.key),
          isActive: e.isActive,
          createdAt: e.createdAt,
        })),
      };
    },
    {
      body: t.Object({
        enableAll: t.Optional(t.Boolean()),
        disableAll: t.Optional(t.Boolean()),
      }),
    },
  )
  .post(
    "/:id/keys/toggle",
    ({ params: { id }, body, set }) => {
      const upstream = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

      if (!upstream) {
        set.status = 404;
        return { success: false, error: "Upstream not found" };
      }

      const entries = parseUpstreamKeyEntries(upstream.apiKeys, upstream.apiKey);
      const target = entries.find((e) => e.id === body.keyId);
      if (!target) {
        set.status = 404;
        return { success: false, error: "Key not found in pool" };
      }

      const newActive = body.isActive !== undefined ? body.isActive : !target.isActive;
      target.isActive = newActive;

      const firstActive = entries.find((e) => e.isActive);

      db.update(upstreamKeys)
        .set({
          apiKey: firstActive ? firstActive.key : entries[0]!.key,
          apiKeys: JSON.stringify(entries),
          updatedAt: Date.now(),
        })
        .where(eq(upstreamKeys.id, id))
        .run();

      return {
        success: true,
        keyId: body.keyId,
        isActive: newActive,
        keyEntries: entries.map((e) => ({
          id: e.id,
          name: e.name,
          maskedKey: maskKey(e.key),
          isActive: e.isActive,
          createdAt: e.createdAt,
        })),
        totalKeysCount: entries.length,
        activeKeysCount: entries.filter((e) => e.isActive).length,
      };
    },
    {
      body: t.Object({
        keyId: t.String(),
        isActive: t.Optional(t.Boolean()),
      }),
    },
  )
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
