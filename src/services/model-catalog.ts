import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { type ClientKey, upstreamKeys } from "../db/schema";
import { applyModelAliases } from "./model-aliases";
import { getOptimizationSettings } from "./optimizer";
import { getActiveUpstreamKeys, parseAllowedProviders, parseUpstreamModels } from "./router";
import { getModelMetrics24h } from "./telemetry";

function getModelCapabilities(modelId: string) {
  const lower = modelId.toLowerCase();
  const isEmbedding = lower.includes("embedding");
  const isAudio = lower.includes("whisper") || lower.includes("tts") || lower.includes("audio");
  const isImage = lower.includes("dall-e") || lower.includes("image");
  const isReasoning =
    lower.includes("o1") ||
    lower.includes("o3") ||
    lower.includes("r1") ||
    lower.includes("deepseek-r1") ||
    lower.includes("thought");
  const isVision =
    lower.includes("vision") ||
    lower.includes("4o") ||
    lower.includes("claude-3") ||
    lower.includes("claude-3.5") ||
    lower.includes("claude-3.7") ||
    lower.includes("gemini") ||
    lower.includes("o1") ||
    lower.includes("vl");

  return {
    completion: !isEmbedding,
    chat_completion: !isEmbedding && !isAudio,
    embeddings: isEmbedding,
    vision: isVision,
    function_calling: !isEmbedding && !isAudio && !lower.includes("o1-mini"),
    tools: !isEmbedding && !isAudio && !lower.includes("o1-mini"),
    tool_choice: !isEmbedding && !isAudio && !lower.includes("o1-mini"),
    json_mode: !isEmbedding,
    json_schema: !isEmbedding,
    streaming: true,
    reasoning: isReasoning,
    image_generation: isImage,
  };
}

export const DEFAULT_CONTEXT_WINDOW = 1_000_000;

function enrichModel(prefix: string, m: any, defaultCreated?: number) {
  const rawId = String(m.id || m.name || "").trim();
  // Strip any existing provider prefix to extract clean model id
  const cleanId = rawId.includes("/") ? rawId.split("/").slice(1).join("/") : rawId;
  const fullId = prefix ? `${prefix}/${cleanId}` : cleanId;

  const created =
    typeof m.created === "number" ? m.created : defaultCreated || Math.floor(Date.now() / 1000);

  const capabilities = m.capabilities || getModelCapabilities(cleanId);
  const type = capabilities.embeddings ? "embeddings" : "chat";

  const modelObj: Record<string, any> = {
    id: fullId,
    object: "model",
    created,
    owned_by: "NekoRouter",
    name: m.name || cleanId,
    description:
      m.description || `${cleanId} routed via Neko-Router${prefix ? ` (${prefix})` : ""}`,
    provider: prefix || m.provider || "NekoRouter",
    type,
    context_window: DEFAULT_CONTEXT_WINDOW,
    context_length: DEFAULT_CONTEXT_WINDOW,
    capabilities,
    permission: [
      {
        id: `modelperm-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        object: "model_permission",
        created,
        allow_create_engine: false,
        allow_sampling: true,
        allow_logprobs: true,
        allow_search_indices: false,
        allow_view: true,
        allow_fine_tuning: false,
        organization: "*",
        group: null,
        is_blocking: false,
      },
    ],
    root: cleanId,
    parent: null,
  };

  // Copy any extra metadata from original, preserving owned_by as NekoRouter
  for (const [key, val] of Object.entries(m)) {
    if (
      key !== "owned_by" &&
      key !== "id" &&
      key !== "object" &&
      key !== "created" &&
      key !== "context_window" &&
      key !== "contextWindow" &&
      key !== "context_length" &&
      key !== "contextLength" &&
      key !== "max_context_tokens" &&
      key !== "max_tokens" &&
      key !== "maxTokens" &&
      key !== "max_output_tokens" &&
      modelObj[key] === undefined
    ) {
      modelObj[key] = val;
    }
  }

  return modelObj;
}

export async function getAvailableModelsList(
  clientKey: ClientKey | null,
  headers?: Headers,
): Promise<any[]> {
  const opt = getOptimizationSettings();
  const authHeader = headers?.get("Authorization");
  const xApiKey = headers?.get("x-api-key");
  const passedKey = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : xApiKey?.trim();

  // Cari provider follow upstream / pass-through yang aktif
  const followUpstream = db
    .select()
    .from(upstreamKeys)
    .where(and(eq(upstreamKeys.followUpstream, 1), eq(upstreamKeys.isActive, 1)))
    .get();

  const allowedProviders = clientKey ? parseAllowedProviders(clientKey.allowedProviders) : [];

  // Tentukan apakah request ini adalah pass-through:
  // 1. Key memiliki flag isFollowUpstream = 1
  // 2. Key adalah 'bb-default'
  // 3. Key hanya mengizinkan follow upstream provider
  const isPassThrough = Boolean(
    clientKey &&
      (clientKey.isFollowUpstream === 1 ||
        clientKey.key === "bb-default" ||
        (followUpstream &&
          allowedProviders.length > 0 &&
          allowedProviders.every(
            (id) => id === followUpstream.id || id === "up_bandelbanget_follow",
          ))),
  );

  // Jika pass-through: tampilkan 100% model langsung dari upstream
  if (isPassThrough && followUpstream) {
    const targetBase = (followUpstream.baseUrl || "https://bandelbanget.xyz/v1").replace(
      /\/+$/,
      "",
    );
    const targetUrl = targetBase.endsWith("/v1")
      ? `${targetBase}/models`
      : `${targetBase}/v1/models`;

    let authToSend: string;
    if (passedKey && passedKey !== "bb-default" && !passedKey.startsWith("sk-neko-")) {
      authToSend = `Bearer ${passedKey}`;
    } else if (followUpstream.apiKey) {
      authToSend = `Bearer ${followUpstream.apiKey}`;
    } else {
      authToSend = authHeader || "Bearer bb-default";
    }

    try {
      const upstreamRes = await fetch(targetUrl, {
        method: "GET",
        headers: {
          Authorization: authToSend,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(15000),
      });

      if (upstreamRes.ok) {
        const data = (await upstreamRes.json()) as any;
        if (Array.isArray(data?.data)) {
          return applyModelAliases(
            data.data.map((m: any) => ({
              ...m,
              owned_by: "NekoRouter",
              context_window: m?.context_window ?? DEFAULT_CONTEXT_WINDOW,
              context_length: m?.context_length ?? DEFAULT_CONTEXT_WINDOW,
            })),
          );
        }
      } else {
        console.warn("Pass-through /models upstream responded with status", upstreamRes.status);
      }
    } catch (err) {
      console.error("Failed to proxy /v1/models directly to upstream:", err);
    }

    // Fallback: fetch live models via BandelBanget helper
    try {
      const { fetchBandelBangetLiveModels } = await import("./bandelbanget");
      const liveModels = await fetchBandelBangetLiveModels();
      return applyModelAliases(
        liveModels.map((m) => enrichModel("", { ...m, owned_by: "NekoRouter" })),
      );
    } catch (_e) {
      return [];
    }
  }

  const activeOpenAI = getActiveUpstreamKeys("openai");
  const activeAnthropic = getActiveUpstreamKeys("anthropic");
  const allActive = [...activeOpenAI, ...activeAnthropic].filter((u) => u.isActive);

  if (allActive.length === 0) {
    return [];
  }

  const enabledModelMap = new Map<string, any>();

  // KASUS 1: Fetch menggunakan Client Key tertentu -> HANYA model yang diizinkan & aktif pada key tersebut
  if (clientKey) {
    const allowed = parseAllowedProviders(clientKey.allowedProviders);
    if (allowed.length === 0) {
      return [];
    }

    const hasSpecificUpstreamIds = allowed.some((a) => a.startsWith("up_"));
    const permittedUpstreams = allActive.filter((u) => {
      if (hasSpecificUpstreamIds) {
        return allowed.includes(u.id);
      }
      return allowed.includes(u.id) || allowed.includes(u.provider);
    });

    for (const upstream of permittedUpstreams) {
      // Jika salah satu upstream yang diizinkan adalah follow upstream, ambil live models 100%
      if ((upstream as any).followUpstream) {
        try {
          const { fetchBandelBangetLiveModels } = await import("./bandelbanget");
          const liveModels = await fetchBandelBangetLiveModels();
          for (const lm of liveModels) {
            if (!enabledModelMap.has(lm.id)) {
              const enriched = enrichModel("", { ...lm, owned_by: "NekoRouter" });
              enabledModelMap.set(lm.id, enriched);
            }
          }
        } catch (_e) {}
        continue;
      }

      const rawPrefix = opt.modelPrefixEnabled && upstream.prefix ? upstream.prefix.trim() : "";
      const models = parseUpstreamModels(upstream.models);
      for (const m of models) {
        // HANYA model yang diaktifkan (enabled === true)
        if (m.enabled) {
          const enriched = enrichModel(rawPrefix, m);
          enabledModelMap.set(enriched.id, enriched);
        }
      }
    }

    return applyModelAliases(Array.from(enabledModelMap.values()));
  }

  // KASUS 2: Fetch tanpa Key (Publik) -> Tampilkan seluruh model aktif yang ada di semua provider
  for (const upstream of allActive) {
    if ((upstream as any).followUpstream) continue;

    const rawPrefix = opt.modelPrefixEnabled && upstream.prefix ? upstream.prefix.trim() : "";
    const models = parseUpstreamModels(upstream.models);
    for (const m of models) {
      if (m.enabled) {
        const enriched = enrichModel(rawPrefix, m);
        enabledModelMap.set(enriched.id, enriched);
      }
    }
  }

  // Jika ada follow upstream aktif, tambahkan live models-nya ke daftar publik
  if (followUpstream) {
    try {
      const { fetchBandelBangetLiveModels } = await import("./bandelbanget");
      const liveModels = await fetchBandelBangetLiveModels();
      for (const lm of liveModels) {
        if (!enabledModelMap.has(lm.id)) {
          const enriched = enrichModel("", { ...lm, owned_by: "NekoRouter" });
          enabledModelMap.set(lm.id, enriched);
        }
      }
    } catch (_e) {}
  }

  return applyModelAliases(Array.from(enabledModelMap.values()));
}

export async function proxyOpenAIModels(
  clientKey: ClientKey | null,
  headers?: Headers,
): Promise<Response> {
  const data = await getAvailableModelsList(clientKey, headers);
  return new Response(JSON.stringify({ object: "list", data }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

export async function getModelStatusResponse(
  clientKey: ClientKey | null,
  headers?: Headers,
  filterModel?: string,
): Promise<Response> {
  const models = await getAvailableModelsList(clientKey, headers);
  const metricsMap = getModelMetrics24h(24 * 60 * 60 * 1000);

  let targetModels = models;
  if (filterModel && filterModel.trim().length > 0) {
    const cleanFilter = filterModel.trim().toLowerCase();
    targetModels = models.filter((m) => {
      const id = String(m.id || "").toLowerCase();
      const name = String(m.name || "").toLowerCase();
      const root = String(m.root || "").toLowerCase();
      return id === cleanFilter || name === cleanFilter || root === cleanFilter;
    });

    if (targetModels.length === 0) {
      return new Response(
        JSON.stringify({
          error: {
            message: `Model '${filterModel}' does not exist or is not accessible with the provided credentials.`,
            type: "invalid_request_error",
            param: "model",
            code: "model_not_found",
          },
        }),
        {
          status: 404,
          headers: { "Content-Type": "application/json" },
        },
      );
    }
  }

  const data = targetModels.map((m) => {
    const rawId = String(m.id || "");
    const cleanId = rawId.includes("/") ? rawId.split("/").slice(1).join("/") : rawId;
    const rootId = String(m.root || cleanId);

    const metric =
      metricsMap.get(rawId) ||
      metricsMap.get(cleanId) ||
      metricsMap.get(rootId) ||
      Array.from(metricsMap.entries()).find(([k]) => {
        const kClean = k.includes("/") ? k.split("/").slice(1).join("/") : k;
        return kClean.toLowerCase() === cleanId.toLowerCase();
      })?.[1];

    const totalRequests = metric?.totalRequests || 0;
    const successRequests = metric?.successRequests || 0;
    const errorRequests = metric?.errorRequests || 0;
    const successRate = metric?.successRate ?? (totalRequests > 0 ? 0 : 100.0);
    const avgLatencyMs = metric?.avgLatencyMs || 0;
    const avgTps = metric?.avgTps || 0;
    const status = metric?.status || "idle";

    return {
      id: m.id,
      model: m.id,
      name: m.name || cleanId,
      provider: m.provider || m.owned_by || "openai",
      status, // "operational" | "degraded" | "offline" | "idle"
      latency_ms: avgLatencyMs,
      tps: avgTps,
      is_available: true,
      context_window: m.context_window || m.context_length || DEFAULT_CONTEXT_WINDOW,
      summary_24h: {
        total_requests: totalRequests,
        success_requests: successRequests,
        error_requests: errorRequests,
        success_rate: successRate,
        avg_latency_ms: avgLatencyMs,
        min_latency_ms: metric?.minLatencyMs || 0,
        max_latency_ms: metric?.maxLatencyMs || 0,
        avg_tps: avgTps,
        min_tps: metric?.minTps || 0,
        max_tps: metric?.maxTps || 0,
        prompt_tokens: metric?.promptTokens || 0,
        completion_tokens: metric?.completionTokens || 0,
        cached_tokens: metric?.cachedTokens || 0,
        total_tokens: metric?.totalTokens || 0,
        last_request_at: metric?.lastRequestAt || null,
      },
    };
  });

  return new Response(
    JSON.stringify({
      object: "list",
      window: "24h",
      window_seconds: 86400,
      timestamp: new Date().toISOString(),
      total_models: data.length,
      data,
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    },
  );
}
