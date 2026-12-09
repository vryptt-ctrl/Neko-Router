import type { ClientKey } from "../db/schema";
import {
  anthropicToOpenAI,
  estimateInputTokens,
  openAIToAnthropicRequest,
  resolveCompatModel,
} from "./anthropic-compat";
import { FAILOVER_MAX_PROVIDERS, isRetryableStatus } from "./failover";
import { resolveModelAlias } from "./model-aliases";
import { proxyAnthropicMessagesDirect } from "./proxy/anthropic";
import { proxyOpenAIChatCompletionsDirect } from "./proxy/openai";
import {
  adaptAnthropicResponseToOpenAI,
  adaptOpenAIResponseToAnthropic,
} from "./proxy/response-adapters";
import { filterSelfReferencingUpstreams, selectUpstreamCandidates } from "./router";

// OpenAI-compatible provider is available for the requested model.
async function proxyOpenAIChatCompletionsViaAnthropic(
  reqHeaders: Headers,
  body: any,
  clientKey: ClientKey | null,
  clientSignal?: AbortSignal,
): Promise<Response | null> {
  const requestedModel = (body && typeof body === "object" ? body.model : "") || "unknown";

  const directSelection = selectUpstreamCandidates(
    "anthropic",
    requestedModel,
    clientKey,
    FAILOVER_MAX_PROVIDERS,
    { preview: true },
  );
  let candidates = filterSelfReferencingUpstreams(directSelection.upstreams, reqHeaders).upstreams;
  let targetModel = requestedModel;

  if (candidates.length === 0) {
    const relaxedSelection = selectUpstreamCandidates(
      "anthropic",
      undefined,
      clientKey,
      FAILOVER_MAX_PROVIDERS,
      { preview: true },
    );
    candidates = filterSelfReferencingUpstreams(relaxedSelection.upstreams, reqHeaders).upstreams;

    if (candidates.length === 0) return null;

    targetModel = resolveCompatModel(candidates[0]!, requestedModel) || requestedModel;
  }

  const anthropicBody = openAIToAnthropicRequest({
    ...(body && typeof body === "object" ? body : {}),
    model: targetModel,
  });
  anthropicBody.model = targetModel;

  const wantsStream = Boolean(anthropicBody.stream);
  const upstreamResponse = await proxyAnthropicMessagesDirect(
    reqHeaders,
    anthropicBody,
    clientKey,
    clientSignal,
    { skipCache: true },
  );

  return adaptAnthropicResponseToOpenAI(upstreamResponse, targetModel, wantsStream);
}

export async function proxyOpenAIChatCompletions(
  reqHeaders: Headers,
  body: any,
  clientKey: ClientKey | null,
  clientSignal?: AbortSignal,
  options?: { skipCache?: boolean; skipCrossFallback?: boolean },
): Promise<Response> {
  if (body && typeof body === "object" && typeof body.model === "string") {
    body = { ...body, model: resolveModelAlias(body.model) };
  }
  const requestedModel = (body && typeof body === "object" ? body.model : "") || "unknown";
  const selection = selectUpstreamCandidates(
    "openai",
    requestedModel,
    clientKey,
    FAILOVER_MAX_PROVIDERS,
    { preview: true },
  );
  const { upstreams } = filterSelfReferencingUpstreams(selection.upstreams, reqHeaders);

  if (upstreams.length === 0) {
    if (!options?.skipCrossFallback) {
      const bridged = await proxyOpenAIChatCompletionsViaAnthropic(
        reqHeaders,
        body,
        clientKey,
        clientSignal,
      );
      if (bridged) return bridged;
    }
    return proxyOpenAIChatCompletionsDirect(reqHeaders, body, clientKey, clientSignal, {
      skipCache: options?.skipCache,
    });
  }

  const nativeResponse = await proxyOpenAIChatCompletionsDirect(
    reqHeaders,
    body,
    clientKey,
    clientSignal,
    { skipCache: options?.skipCache },
  );

  if (options?.skipCrossFallback || !isRetryableStatus(nativeResponse.status)) {
    return nativeResponse;
  }

  const bridged = await proxyOpenAIChatCompletionsViaAnthropic(
    reqHeaders,
    body,
    clientKey,
    clientSignal,
  );
  if (!bridged) return nativeResponse;

  try {
    await nativeResponse.body?.cancel();
  } catch (_e) {
    // Ignore body cancellation failure
  }
  return bridged;
}

// Many OpenAI-compatible upstreams only accept the legacy "system" role and
// reject the newer "developer" role (400 unknown variant `developer`).
// Clients such as Android Studio's agent send "developer" system prompts.

async function proxyAnthropicMessagesViaOpenAI(
  reqHeaders: Headers,
  body: any,
  clientKey: ClientKey | null,
  clientSignal?: AbortSignal,
): Promise<Response | null> {
  const requestedModel = (body && typeof body === "object" ? body.model : "") || "unknown";

  const directSelection = selectUpstreamCandidates(
    "openai",
    requestedModel,
    clientKey,
    FAILOVER_MAX_PROVIDERS,
    { preview: true },
  );
  let candidates = filterSelfReferencingUpstreams(directSelection.upstreams, reqHeaders).upstreams;
  let targetModel = requestedModel;

  if (candidates.length === 0) {
    // Claude Code sends claude-* model ids that typically do not exist on an
    // OpenAI-compatible provider. Retry without the model filter and map the
    // request to the provider's first enabled model.
    const relaxedSelection = selectUpstreamCandidates(
      "openai",
      undefined,
      clientKey,
      FAILOVER_MAX_PROVIDERS,
      { preview: true },
    );
    candidates = filterSelfReferencingUpstreams(relaxedSelection.upstreams, reqHeaders).upstreams;

    if (candidates.length === 0) return null;

    targetModel = resolveCompatModel(candidates[0]!, requestedModel) || requestedModel;
  }

  const openAIBody = anthropicToOpenAI({
    ...(body && typeof body === "object" ? body : {}),
    model: targetModel,
  });
  openAIBody.model = targetModel;

  const estimatedInputTokens = estimateInputTokens(body);
  const wantsStream = Boolean(openAIBody.stream);

  const upstreamResponse = await proxyOpenAIChatCompletions(
    reqHeaders,
    openAIBody,
    clientKey,
    clientSignal,
    { skipCache: true, skipCrossFallback: true },
  );

  return adaptOpenAIResponseToAnthropic(
    upstreamResponse,
    targetModel,
    estimatedInputTokens,
    wantsStream,
  );
}

export async function proxyAnthropicMessages(
  reqHeaders: Headers,
  body: any,
  clientKey: ClientKey | null,
  clientSignal?: AbortSignal,
): Promise<Response> {
  if (body && typeof body === "object" && typeof body.model === "string") {
    body = { ...body, model: resolveModelAlias(body.model) };
  }
  const requestedModel = (body && typeof body === "object" ? body.model : "") || "unknown";

  const selection = selectUpstreamCandidates(
    "anthropic",
    requestedModel,
    clientKey,
    FAILOVER_MAX_PROVIDERS,
    { preview: true },
  );
  const { upstreams } = filterSelfReferencingUpstreams(selection.upstreams, reqHeaders);

  if (upstreams.length === 0) {
    const compatResponse = await proxyAnthropicMessagesViaOpenAI(
      reqHeaders,
      body,
      clientKey,
      clientSignal,
    );
    if (compatResponse) return compatResponse;

    return proxyAnthropicMessagesDirect(reqHeaders, body, clientKey, clientSignal);
  }

  const nativeResponse = await proxyAnthropicMessagesDirect(
    reqHeaders,
    body,
    clientKey,
    clientSignal,
  );

  if (!isRetryableStatus(nativeResponse.status)) return nativeResponse;

  const compatResponse = await proxyAnthropicMessagesViaOpenAI(
    reqHeaders,
    body,
    clientKey,
    clientSignal,
  );
  if (!compatResponse) return nativeResponse;

  try {
    await nativeResponse.body?.cancel();
  } catch (_e) {
    // Ignore body cancellation failure
  }
  return compatResponse;
}
