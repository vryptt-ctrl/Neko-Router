import type { ClientKey, UpstreamKey } from "../../db/schema";
import { checkClientRateLimit, incrementClientKeyTokens } from "../auth";
import { buildFailoverKeyCandidates, FAILOVER_MAX_PROVIDERS, isRetryableStatus } from "../failover";
import {
  computeCacheKey,
  getCachedResponse,
  getOptimizationSettings,
  optimizeRequestBody,
  setCachedResponse,
} from "../optimizer";
import {
  filterSelfReferencingUpstreams,
  getActiveUpstreamKeyEntries,
  getApiKeyForUpstream,
  getBaseUrl,
  resolveUpstreamModelId,
  selectUpstreamCandidates,
} from "../router";
import { recordTelemetry, registerActiveRequest } from "../telemetry";
import { serveAnthropicCachedResponse } from "./cached-responses";
import { createAnthropicStreamTelemetry } from "./stream-telemetry";

export async function proxyAnthropicMessagesDirect(
  reqHeaders: Headers,
  body: any,
  clientKey: ClientKey | null,
  clientSignal?: AbortSignal,
  options?: { skipCache?: boolean },
): Promise<Response> {
  const startTime = performance.now();
  const requestedModel = (body && typeof body === "object" ? body.model : "") || "unknown";
  const selection = selectUpstreamCandidates(
    "anthropic",
    requestedModel,
    clientKey,
    FAILOVER_MAX_PROVIDERS,
  );
  const { upstreams: upstreamCandidates, blocked: selfLoopUpstreams } =
    filterSelfReferencingUpstreams(selection.upstreams, reqHeaders);

  if (upstreamCandidates.length === 0) {
    if (selfLoopUpstreams.length > 0) {
      return new Response(
        JSON.stringify({
          type: "error",
          error: {
            type: "router_error",
            message:
              "Upstream provider points back to Neko-Router's own endpoint (routing loop detected). Change its Base URL to a real upstream provider.",
          },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }
    const isForbidden = selection.error === "no_allowed_providers";
    const isModelDisabled = selection.error === "model_not_enabled";
    return new Response(
      JSON.stringify({
        type: "error",
        error: {
          type: isForbidden
            ? "permission_error"
            : isModelDisabled
              ? "invalid_request_error"
              : "router_error",
          message:
            selection.message ||
            (isModelDisabled
              ? `Model '${requestedModel}' is not enabled on any active Anthropic upstream provider. Enable it in Upstream Settings.`
              : "No active Anthropic upstream key configured in Neko-Router"),
        },
      }),
      {
        status: isForbidden ? 403 : isModelDisabled ? 400 : 503,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  let upstream: UpstreamKey = upstreamCandidates[0]!;

  if (clientKey) {
    if (
      clientKey.tokenLimit !== null &&
      clientKey.tokenLimit !== undefined &&
      clientKey.tokenLimit > 0
    ) {
      if ((clientKey.usedTokens || 0) >= clientKey.tokenLimit) {
        return new Response(
          JSON.stringify({
            type: "error",
            error: {
              type: "insufficient_quota",
              message: `Token quota exceeded. Your key has consumed ${(clientKey.usedTokens || 0).toLocaleString()} of ${clientKey.tokenLimit.toLocaleString()} allocated tokens.`,
            },
          }),
          { status: 429, headers: { "Content-Type": "application/json" } },
        );
      }
    }

    if (clientKey.rateLimit && !checkClientRateLimit(clientKey.id, clientKey.rateLimit)) {
      return new Response(
        JSON.stringify({
          type: "error",
          error: {
            type: "rate_limit_error",
            message: `Rate limit exceeded. Key is restricted to ${clientKey.rateLimit} requests per minute.`,
          },
        }),
        { status: 429, headers: { "Content-Type": "application/json" } },
      );
    }
  }

  const opt = getOptimizationSettings();
  const optimizedBody = optimizeRequestBody(body, "anthropic");

  // Forward the full upstream model name instead of a stripped alias.
  if (optimizedBody && typeof optimizedBody.model === "string") {
    optimizedBody.model = resolveUpstreamModelId(upstream, optimizedBody.model);
  }

  const model = optimizedBody?.model || "unknown";
  const isStream = Boolean(optimizedBody?.stream);

  const reqId = `req_${crypto.randomUUID().replace(/-/g, "")}`;
  const finishActive = registerActiveRequest({
    id: reqId,
    clientKeyId: clientKey?.id,
    upstreamKeyId: upstream.id,
    provider: "anthropic",
    model,
    startedAt: startTime,
  });

  // Check Exact Response Cache for Anthropic
  let cacheKey = "";
  if (opt.cacheEnabled && !options?.skipCache) {
    try {
      cacheKey = await computeCacheKey(
        "anthropic",
        model,
        {
          system: optimizedBody.system,
          messages: optimizedBody.messages,
        },
        `${clientKey?.id || "anon"}:${upstream.id}`,
      );
      const cached = getCachedResponse(cacheKey);
      if (cached) {
        return serveAnthropicCachedResponse(cached, {
          model,
          upstreamKeyId: upstream.id,
          clientKey,
          isStream,
          startTime,
          finishActive,
        });
      }
    } catch (_e) {
      // Continue upstream on cache error
    }
  }

  let upstreamUrl = `${getBaseUrl(upstream)}/v1/messages`;

  const buildAnthropicHeaders = (apiKey: string): Record<string, string> => {
    const headerMap: Record<string, string> = {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": reqHeaders.get("anthropic-version") || "2023-06-01",
    };
    const anthropicBeta = reqHeaders.get("anthropic-beta");
    if (anthropicBeta) {
      headerMap["anthropic-beta"] = anthropicBeta;
    }
    return headerMap;
  };

  const timeoutSeconds = Number(opt.requestTimeoutSeconds) || 0;
  const controller = new AbortController();
  let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
  if (timeoutSeconds > 0) {
    timeoutTimer = setTimeout(() => {
      controller.abort(new Error(`Request timed out after ${timeoutSeconds}s`));
    }, timeoutSeconds * 1000);
  }

  if (clientSignal) {
    if (clientSignal.aborted) {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      controller.abort();
      finishActive();
    } else {
      clientSignal.addEventListener(
        "abort",
        () => {
          if (timeoutTimer) clearTimeout(timeoutTimer);
          controller.abort();
          finishActive();
        },
        { once: true },
      );
    }
  }

  let upstreamResponse!: Response;
  let responseResolved = false;
  let lastAttemptError: any = null;
  let lastErrorResponse: Response | null = null;

  providerLoop: for (const candidate of upstreamCandidates) {
    upstream = candidate;
    finishActive.setUpstream(candidate.id);
    upstreamUrl = `${getBaseUrl(candidate)}/v1/messages`;

    const keyCandidates = buildFailoverKeyCandidates(
      getApiKeyForUpstream(candidate),
      getActiveUpstreamKeyEntries(candidate),
    );

    for (let attempt = 0; attempt < keyCandidates.length; attempt++) {
      try {
        const response = await fetch(upstreamUrl, {
          method: "POST",
          headers: buildAnthropicHeaders(keyCandidates[attempt]!),
          body: JSON.stringify(optimizedBody),
          signal: controller.signal,
        });
        if (response.ok) {
          if (lastErrorResponse) {
            try {
              await lastErrorResponse.body?.cancel();
            } catch (_cancelErr) {
              // Ignore body cancellation failure
            }
            lastErrorResponse = null;
          }
          upstreamResponse = response;
          responseResolved = true;
          break providerLoop;
        }
        if (!isRetryableStatus(response.status)) {
          if (lastErrorResponse) {
            try {
              await lastErrorResponse.body?.cancel();
            } catch (_cancelErr) {
              // Ignore body cancellation failure
            }
          }
          lastErrorResponse = response;
          break providerLoop;
        }
        if (lastErrorResponse) {
          try {
            await lastErrorResponse.body?.cancel();
          } catch (_cancelErr) {
            // Ignore body cancellation failure before failover
          }
        }
        lastErrorResponse = response;
        lastAttemptError = null;
      } catch (err: any) {
        lastAttemptError = err;
        if (controller.signal.aborted) break providerLoop;
      }
    }
  }

  if (!responseResolved) {
    if (lastErrorResponse) {
      upstreamResponse = lastErrorResponse;
    } else {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      finishActive();
      const isTimeout = controller.signal.aborted && timeoutSeconds > 0;
      const durationMs = Math.round(performance.now() - startTime);
      const statusCode = isTimeout ? 504 : 502;
      const errorMsg = isTimeout
        ? `Gateway timeout: Request duration exceeded configured limit of ${timeoutSeconds}s.`
        : lastAttemptError?.message || "Failed to reach Anthropic upstream";

      recordTelemetry({
        clientKeyId: clientKey?.id,
        clientKeyName: clientKey?.name,
        upstreamKeyId: upstream.id,
        provider: "anthropic",
        endpoint: "/v1/messages",
        model,
        promptTokens: 0,
        completionTokens: 0,
        cachedTokens: 0,
        totalTokens: 0,
        statusCode,
        durationMs,
        isStreaming: isStream,
        errorMessage: errorMsg,
      });

      return new Response(
        JSON.stringify({
          type: "error",
          error: {
            type: isTimeout ? "timeout_error" : "gateway_error",
            message: errorMsg,
          },
        }),
        { status: statusCode, headers: { "Content-Type": "application/json" } },
      );
    }
  }

  // Handle upstream error
  if (!upstreamResponse.ok) {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    finishActive();
    const errorText = await upstreamResponse.text();
    const durationMs = Math.round(performance.now() - startTime);
    recordTelemetry({
      clientKeyId: clientKey?.id,
      clientKeyName: clientKey?.name,
      upstreamKeyId: upstream.id,
      provider: "anthropic",
      endpoint: "/v1/messages",
      model,
      promptTokens: 0,
      completionTokens: 0,
      cachedTokens: 0,
      totalTokens: 0,
      statusCode: upstreamResponse.status,
      durationMs,
      isStreaming: isStream,
      errorMessage: errorText.slice(0, 500),
    });

    return new Response(errorText, {
      status: upstreamResponse.status,
      headers: {
        "Content-Type": upstreamResponse.headers.get("content-type") || "application/json",
      },
    });
  }

  // Handle Non-Streaming Anthropic Response
  if (!isStream || !upstreamResponse.body) {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    finishActive();
    const responseData = (await upstreamResponse.json()) as any;
    const durationMs = Math.round(performance.now() - startTime);
    const usage = responseData?.usage || {};
    const promptTokens = usage.input_tokens || 0;
    const completionTokens = usage.output_tokens || 0;
    const cachedTokens = usage.cache_read_input_tokens || 0;
    const totalTokens = promptTokens + completionTokens;

    recordTelemetry({
      clientKeyId: clientKey?.id,
      clientKeyName: clientKey?.name,
      upstreamKeyId: upstream.id,
      provider: "anthropic",
      endpoint: "/v1/messages",
      model,
      promptTokens,
      completionTokens,
      cachedTokens,
      totalTokens,
      statusCode: upstreamResponse.status,
      durationMs,
      isStreaming: false,
    });

    if (clientKey && totalTokens > 0) {
      incrementClientKeyTokens(clientKey.id, totalTokens);
    }

    if (opt.cacheEnabled && cacheKey && !options?.skipCache) {
      setCachedResponse(
        cacheKey,
        "anthropic",
        model,
        responseData,
        promptTokens,
        completionTokens,
        opt.cacheTtlSeconds,
      );
    }

    return new Response(JSON.stringify(responseData), {
      status: upstreamResponse.status,
      headers: {
        "Content-Type": "application/json",
        "X-Cache-Status": "MISS",
      },
    });
  }

  // Handle Streaming Passthrough for Anthropic SSE
  const transformStream = createAnthropicStreamTelemetry({
    model,
    upstreamKeyId: upstream.id,
    clientKey,
    statusCode: upstreamResponse.status,
    startTime,
    finishActive,
    clearTimer: () => {
      if (timeoutTimer) clearTimeout(timeoutTimer);
    },
  });

  const responseHeaders = new Headers();
  responseHeaders.set(
    "Content-Type",
    upstreamResponse.headers.get("content-type") || "text/event-stream",
  );
  responseHeaders.set("Cache-Control", "no-cache");
  responseHeaders.set("Connection", "keep-alive");
  responseHeaders.set("X-Accel-Buffering", "no");
  responseHeaders.set("X-Cache-Status", "MISS");

  return new Response(upstreamResponse.body.pipeThrough(transformStream), {
    status: upstreamResponse.status,
    headers: responseHeaders,
  });
}
