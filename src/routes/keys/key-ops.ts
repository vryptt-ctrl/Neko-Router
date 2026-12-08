import { eq } from "drizzle-orm";
import { Elysia, t } from "elysia";
import { db } from "../../db";
import { clientKeys } from "../../db/schema";
import { authMiddleware } from "../../middleware/auth";
import { generateKeyString, getFollowUpstreamIds } from "./helpers";

export const keysKeyOpsRoutes = new Elysia({ prefix: "/api/keys" })
  .use(authMiddleware)
  .onBeforeHandle(({ isAdmin, apiKey, set }) => {
    if (!isAdmin && !apiKey) {
      set.status = 401;
      return { error: "Unauthorized access to Secret Keys" };
    }
  })
  .post(
    "/:id/rotate",
    ({ params: { id }, body, set }) => {
      const existing = db.select().from(clientKeys).where(eq(clientKeys.id, id)).get();

      if (!existing) {
        set.status = 404;
        return { error: "Key not found" };
      }

      const customKey = body?.customKey;
      const newKeyStr = generateKeyString(customKey);

      const duplicate = db.select().from(clientKeys).where(eq(clientKeys.key, newKeyStr)).get();

      if (duplicate && duplicate.id !== id) {
        set.status = 400;
        return { error: "API Key string already exists" };
      }

      db.update(clientKeys).set({ key: newKeyStr }).where(eq(clientKeys.id, id)).run();

      const displayKey =
        newKeyStr.length > 14 ? `${newKeyStr.slice(0, 10)}...${newKeyStr.slice(-4)}` : newKeyStr;

      return {
        success: true,
        message: "Secret key rotated successfully",
        key: newKeyStr,
        displayKey,
      };
    },
    {
      body: t.Optional(
        t.Object({
          customKey: t.Optional(t.String()),
        }),
      ),
    },
  )
  .post(
    "/:id/regenerate",
    ({ params: { id }, body, set }) => {
      const existing = db.select().from(clientKeys).where(eq(clientKeys.id, id)).get();

      if (!existing) {
        set.status = 404;
        return { error: "Key not found" };
      }

      const customKey = body?.customKey;
      const newKeyStr = generateKeyString(customKey);

      const duplicate = db.select().from(clientKeys).where(eq(clientKeys.key, newKeyStr)).get();

      if (duplicate && duplicate.id !== id) {
        set.status = 400;
        return { error: "API Key string already exists" };
      }

      db.update(clientKeys).set({ key: newKeyStr }).where(eq(clientKeys.id, id)).run();

      const displayKey =
        newKeyStr.length > 14 ? `${newKeyStr.slice(0, 10)}...${newKeyStr.slice(-4)}` : newKeyStr;

      return {
        success: true,
        message: "Secret key regenerated successfully",
        key: newKeyStr,
        displayKey,
      };
    },
    {
      body: t.Optional(
        t.Object({
          customKey: t.Optional(t.String()),
        }),
      ),
    },
  )
  .post(
    "/:id/adjust-quota",
    ({ params: { id }, body, set }) => {
      const existing = db.select().from(clientKeys).where(eq(clientKeys.id, id)).get();

      if (!existing) {
        set.status = 404;
        return { error: "Key not found" };
      }

      const updateData: Partial<typeof clientKeys.$inferInsert> = {};

      if (body.deltaTokenLimit !== undefined) {
        const current = existing.tokenLimit || 0;
        const next = current + body.deltaTokenLimit;
        updateData.tokenLimit = next > 0 ? Math.floor(next) : null;
      }
      if (body.setTokenLimit !== undefined) {
        updateData.tokenLimit =
          body.setTokenLimit !== null && body.setTokenLimit > 0
            ? Math.floor(body.setTokenLimit)
            : null;
      }
      if (body.deltaUsedTokens !== undefined) {
        updateData.usedTokens = Math.max(
          0,
          Math.floor((existing.usedTokens || 0) + body.deltaUsedTokens),
        );
      }
      if (body.setUsedTokens !== undefined) {
        updateData.usedTokens = Math.max(0, Math.floor(body.setUsedTokens));
      }
      if (body.resetUsed === true) {
        updateData.usedTokens = 0;
      }
      if (body.setRateLimit !== undefined) {
        updateData.rateLimit =
          body.setRateLimit !== null && body.setRateLimit > 0
            ? Math.floor(body.setRateLimit)
            : null;
      }

      db.update(clientKeys).set(updateData).where(eq(clientKeys.id, id)).run();

      const updated = db.select().from(clientKeys).where(eq(clientKeys.id, id)).get();

      return {
        success: true,
        message: "Key quota and limits updated successfully",
        key: updated,
      };
    },
    {
      body: t.Object({
        deltaTokenLimit: t.Optional(t.Number()),
        setTokenLimit: t.Optional(t.Nullable(t.Number())),
        deltaUsedTokens: t.Optional(t.Number()),
        setUsedTokens: t.Optional(t.Number()),
        resetUsed: t.Optional(t.Boolean()),
        setRateLimit: t.Optional(t.Nullable(t.Number())),
      }),
    },
  )
  .post("/:id/reset-quota", ({ params: { id }, set }) => {
    const existing = db.select().from(clientKeys).where(eq(clientKeys.id, id)).get();

    if (!existing) {
      set.status = 404;
      return { error: "Key not found" };
    }

    db.update(clientKeys).set({ usedTokens: 0 }).where(eq(clientKeys.id, id)).run();

    return { success: true, message: "Token quota usage reset to 0" };
  })
  .post(
    "/:id/toggle-provider",
    ({ params: { id }, body, set }) => {
      const existing = db.select().from(clientKeys).where(eq(clientKeys.id, id)).get();

      if (!existing) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }

      const followIds = getFollowUpstreamIds();
      let currentAllowed: string[] = [];
      try {
        if (existing.allowedProviders) currentAllowed = JSON.parse(existing.allowedProviders);
      } catch (_e) {}
      currentAllowed = currentAllowed.filter((p) => p !== "openai");

      let updatedAllowed: string[];
      const providerId = body.providerId;
      const isTargetFollow = followIds.has(providerId);

      const willAllow =
        body.allowed !== undefined ? body.allowed : !currentAllowed.includes(providerId);

      if (willAllow) {
        if (isTargetFollow) {
          // Exclusivity: Pass-through cannot be mixed with normal providers
          updatedAllowed = [providerId];
        } else {
          // Normal provider: remove any pass-through
          const nonFollow = currentAllowed.filter((p) => !followIds.has(p));
          updatedAllowed = nonFollow.includes(providerId) ? nonFollow : [...nonFollow, providerId];
        }
      } else {
        updatedAllowed = currentAllowed.filter((p) => p !== providerId);
      }

      const hasFollow = updatedAllowed.some((p) => followIds.has(p));

      db.update(clientKeys)
        .set({
          allowedProviders: JSON.stringify(updatedAllowed),
          isFollowUpstream: hasFollow ? 1 : 0,
        })
        .where(eq(clientKeys.id, id))
        .run();

      return {
        success: true,
        allowedProviders: updatedAllowed,
      };
    },
    {
      body: t.Object({
        providerId: t.String(),
        allowed: t.Optional(t.Boolean()),
      }),
    },
  )
  .post(
    "/batch-delete",
    ({ body, set }) => {
      const { ids } = body;
      if (!Array.isArray(ids) || ids.length === 0) {
        set.status = 400;
        return { error: "No key IDs provided" };
      }
      for (const id of ids) {
        db.delete(clientKeys).where(eq(clientKeys.id, id)).run();
      }
      return { success: true, deletedCount: ids.length };
    },
    {
      body: t.Object({
        ids: t.Array(t.String()),
      }),
    },
  );
