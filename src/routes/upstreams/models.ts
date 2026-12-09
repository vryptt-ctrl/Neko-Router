import { eq } from "drizzle-orm";
import { Elysia, t } from "elysia";
import { db } from "../../db";
import { upstreamKeys } from "../../db/schema";
import { authMiddleware } from "../../middleware/auth";
import { ANTIGRAVITY_DEFAULT_MODELS, fetchAntigravityModels } from "../../services/antigravity";
import { fetchBandelBangetLiveModels } from "../../services/bandelbanget";
import { CODEX_DEFAULT_MODELS } from "../../services/codex";
import { COPILOT_DEFAULT_MODELS, fetchCopilotLiveModels } from "../../services/copilot";
import { getApiKeyForUpstream, getBaseUrl, parseUpstreamModels } from "../../services/router";

// Model discovery and per-provider model toggles.
export const upstreamModelRoutes = new Elysia({ prefix: "/api/upstreams" })
  .use(authMiddleware)
  .onBeforeHandle(({ isAdmin, apiKey, set }) => {
    if (!isAdmin && !apiKey) {
      set.status = 401;
      return { error: "Unauthorized access to upstream keys" };
    }
  })
  .post("/:id/fetch-models", async ({ params: { id }, set }) => {
    const upstream = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

    if (!upstream) {
      set.status = 404;
      return { success: false, error: "Upstream not found" };
    }

    const isFollow = Boolean((upstream as any).followUpstream);
    const key = getApiKeyForUpstream(upstream);
    if (!key && !isFollow) {
      set.status = 400;
      return { success: false, error: "No API key configured for this upstream" };
    }

    const currentModels = parseUpstreamModels(upstream.models);
    const existingEnabledMap = new Map<string, boolean>();
    for (const m of currentModels) {
      existingEnabledMap.set(m.id, m.enabled);
    }

    const upstreamEnabledMap = new Map<string, boolean>();
    let fetchedModelIds: string[] = [];

    try {
      if (isFollow) {
        try {
          const targetBase = (upstream.baseUrl || "https://bandelbanget.xyz/v1").replace(
            /\/+$/,
            "",
          );
          const targetUrl = targetBase.endsWith("/v1")
            ? `${targetBase}/models`
            : `${targetBase}/v1/models`;
          const res = await fetch(targetUrl, {
            headers: key ? { Authorization: `Bearer ${key}` } : { Accept: "application/json" },
            signal: AbortSignal.timeout(15000),
          });
          if (res.ok) {
            const data = (await res.json()) as any;
            if (Array.isArray(data?.data)) {
              for (const m of data.data) {
                if (m?.id) {
                  fetchedModelIds.push(m.id);
                  if (m.enabled !== undefined) {
                    upstreamEnabledMap.set(m.id, Boolean(m.enabled));
                  }
                }
              }
            }
          }
        } catch (_e) {}
        if (fetchedModelIds.length === 0) {
          try {
            const liveModels = await fetchBandelBangetLiveModels();
            for (const m of liveModels) {
              fetchedModelIds.push(m.id);
              upstreamEnabledMap.set(m.id, Boolean(m.enabled));
            }
          } catch (_e) {
            fetchedModelIds = [];
          }
        }
      } else if (upstream.provider === "openai") {
        const isCopilot =
          upstream.baseUrl?.includes("githubcopilot.com") ||
          key.startsWith("ghu_") ||
          key.startsWith("gho_") ||
          upstream.name.toLowerCase().includes("copilot");

        const isAntigravity =
          upstream.baseUrl?.includes("cloudcode-pa.googleapis.com") ||
          key.startsWith("ya29.") ||
          upstream.name.toLowerCase().includes("antigravity");

        const isCodex =
          upstream.baseUrl?.includes("chatgpt.com/backend-api/codex") ||
          upstream.name.toLowerCase().includes("codex");

        if (isCopilot) {
          try {
            const liveModels = await fetchCopilotLiveModels(key);
            fetchedModelIds = liveModels.map((m) => m.id);
          } catch (_e) {
            fetchedModelIds = [...COPILOT_DEFAULT_MODELS];
          }
        } else if (isAntigravity) {
          try {
            const models = await fetchAntigravityModels(key);
            fetchedModelIds = models.map((m) => m.id);
          } catch (_e) {
            fetchedModelIds = [...ANTIGRAVITY_DEFAULT_MODELS];
          }
        } else if (isCodex) {
          fetchedModelIds = [...CODEX_DEFAULT_MODELS];
        } else if (
          upstream.baseUrl?.includes("bandelbanget.xyz") ||
          upstream.name.toLowerCase().includes("bandelbanget")
        ) {
          try {
            const liveModels = await fetchBandelBangetLiveModels();
            if (liveModels.length > 0) {
              fetchedModelIds = liveModels.map((m) => m.id);
            }
          } catch (e) {
            console.error("Failed to fetch live models for BandelBanget:", e);
          }
        } else {
          const url = `${getBaseUrl(upstream)}/models`;
          const res = await fetch(url, {
            headers: { Authorization: `Bearer ${key}` },
            signal: AbortSignal.timeout(12000),
          });
          if (!res.ok) {
            const errText = await res.text();
            return {
              success: false,
              error: `Upstream error HTTP ${res.status}: ${errText.slice(0, 150)}`,
            };
          } else {
            const data = (await res.json()) as any;
            if (Array.isArray(data?.data)) {
              fetchedModelIds = data.data.map((m: any) => m.id).filter(Boolean);
            }
          }
        }
      } else {
        // Anthropic provider
        const url = `${getBaseUrl(upstream)}/v1/models`;
        try {
          const res = await fetch(url, {
            headers: {
              "x-api-key": key,
              "anthropic-version": "2023-06-01",
            },
            signal: AbortSignal.timeout(8000),
          });
          if (res.ok) {
            const data = (await res.json()) as any;
            if (Array.isArray(data?.data)) {
              fetchedModelIds = data.data.map((m: any) => m.id).filter(Boolean);
            }
          }
        } catch (_e) {}

        // Fallback standard Claude catalog if provider endpoint did not return
        if (fetchedModelIds.length === 0) {
          fetchedModelIds = [
            "claude-3-7-sonnet-20250219",
            "claude-3-5-sonnet-20241022",
            "claude-3-5-haiku-20241022",
            "claude-3-opus-20240229",
            "claude-3-sonnet-20240229",
            "claude-3-haiku-20240307",
            "claude-2.1",
            "claude-2.0",
            "claude-instant-1.2",
          ];
        }
      }
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || "Failed to fetch models from provider",
      };
    }

    const uniqueIds = Array.from(new Set(fetchedModelIds)).sort();
    if (uniqueIds.length === 0) {
      return { success: false, error: "No models returned by upstream provider" };
    }

    // DEFAULT OFF SEMUA:
    // Any existing configured models keep their enabled value.
    // All newly fetched models default to enabled: false!
    const newModels = uniqueIds.map((modelId) => ({
      id: modelId,
      enabled: isFollow
        ? (upstreamEnabledMap.get(modelId) ?? true)
        : (existingEnabledMap.get(modelId) ?? false),
    }));

    db.update(upstreamKeys)
      .set({
        models: JSON.stringify(newModels),
        updatedAt: Date.now(),
      })
      .where(eq(upstreamKeys.id, id))
      .run();

    return {
      success: true,
      models: newModels,
      count: newModels.length,
      enabledCount: newModels.filter((m) => m.enabled).length,
    };
  })
  .post(
    "/:id/models/toggle",
    ({ params: { id }, body, set }) => {
      const upstream = db.select().from(upstreamKeys).where(eq(upstreamKeys.id, id)).get();

      if (!upstream) {
        set.status = 404;
        return { success: false, error: "Upstream not found" };
      }

      let models = parseUpstreamModels(upstream.models);

      if (body.enableAll) {
        models = models.map((m) => ({ ...m, enabled: true }));
      } else if (body.disableAll) {
        models = models.map((m) => ({ ...m, enabled: false }));
      } else if (body.modelId) {
        models = models.map((m) =>
          m.id === body.modelId
            ? {
                ...m,
                enabled: body.enabled !== undefined ? body.enabled : !m.enabled,
              }
            : m,
        );
      }

      db.update(upstreamKeys)
        .set({
          models: JSON.stringify(models),
          updatedAt: Date.now(),
        })
        .where(eq(upstreamKeys.id, id))
        .run();

      return {
        success: true,
        models,
        enabledCount: models.filter((m) => m.enabled).length,
      };
    },
    {
      body: t.Object({
        modelId: t.Optional(t.String()),
        enabled: t.Optional(t.Boolean()),
        enableAll: t.Optional(t.Boolean()),
        disableAll: t.Optional(t.Boolean()),
      }),
    },
  );
