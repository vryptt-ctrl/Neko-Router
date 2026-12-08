import {
  anthropicMessageToOpenAISSE,
  anthropicMessageToSSE,
  anthropicToOpenAIResponse,
  createAnthropicToOpenAIStream,
  createOpenAIToAnthropicStream,
  openAIToAnthropic,
} from "../compat";

export async function adaptAnthropicResponseToOpenAI(
  response: Response,
  targetModel: string,
  wantsStream: boolean,
): Promise<Response> {
  const responseHeaders = new Headers();
  const cacheStatus = response.headers.get("X-Cache-Status");
  if (cacheStatus) responseHeaders.set("X-Cache-Status", cacheStatus);

  if (!response.ok) {
    const errorText = await response.text();
    let message = errorText;
    let errorType = "api_error";

    try {
      const parsed = JSON.parse(errorText);
      message = parsed?.error?.message || parsed?.message || errorText;
      if (parsed?.error?.type === "authentication_error") {
        errorType = "authentication_error";
      } else if (parsed?.error?.type === "rate_limit_error") {
        errorType = "rate_limit_error";
      } else if (parsed?.error?.type === "invalid_request_error") {
        errorType = "invalid_request_error";
      }
    } catch (_e) {
      // Keep raw error text
    }

    if (response.status === 401 || response.status === 403) {
      errorType = "authentication_error";
    } else if (response.status === 429) {
      errorType = "rate_limit_error";
    } else if (response.status >= 400 && response.status < 500) {
      errorType = "invalid_request_error";
    }

    responseHeaders.set("Content-Type", "application/json");
    return new Response(
      JSON.stringify({ error: { message, type: errorType, code: "upstream_error" } }),
      { status: response.status, headers: responseHeaders },
    );
  }

  const contentType = response.headers.get("content-type") || "";

  if (contentType.includes("text/event-stream")) {
    if (!response.body) {
      responseHeaders.set("Content-Type", "application/json");
      return new Response(
        JSON.stringify({
          error: { message: "Empty upstream stream", type: "api_error" },
        }),
        { status: 502, headers: responseHeaders },
      );
    }

    responseHeaders.set("Content-Type", "text/event-stream");
    responseHeaders.set("Cache-Control", "no-cache");
    responseHeaders.set("Connection", "keep-alive");
    responseHeaders.set("X-Accel-Buffering", "no");

    return new Response(response.body.pipeThrough(createAnthropicToOpenAIStream(targetModel)), {
      status: response.status,
      headers: responseHeaders,
    });
  }

  const data = await response.json();

  if (wantsStream) {
    responseHeaders.set("Content-Type", "text/event-stream");
    responseHeaders.set("Cache-Control", "no-cache");
    responseHeaders.set("Connection", "keep-alive");
    responseHeaders.set("X-Accel-Buffering", "no");
    return new Response(anthropicMessageToOpenAISSE(data), {
      status: response.status,
      headers: responseHeaders,
    });
  }

  responseHeaders.set("Content-Type", "application/json");
  return new Response(JSON.stringify(anthropicToOpenAIResponse(data, targetModel)), {
    status: response.status,
    headers: responseHeaders,
  });
}

// Bridge OpenAI Chat Completions to Anthropic-format upstreams when no

export async function adaptOpenAIResponseToAnthropic(
  response: Response,
  targetModel: string,
  estimatedInputTokens: number,
  wantsStream: boolean,
): Promise<Response> {
  const responseHeaders = new Headers();
  const cacheStatus = response.headers.get("X-Cache-Status");
  if (cacheStatus) responseHeaders.set("X-Cache-Status", cacheStatus);

  if (!response.ok) {
    const errorText = await response.text();
    let message = errorText;
    try {
      const parsed = JSON.parse(errorText);
      message = parsed?.error?.message || parsed?.message || errorText;
    } catch (_e) {
      // Keep raw error text
    }

    let errorType = "api_error";
    if (response.status === 401 || response.status === 403) {
      errorType = "authentication_error";
    } else if (response.status === 429) {
      errorType = "rate_limit_error";
    } else if (response.status >= 400 && response.status < 500) {
      errorType = "invalid_request_error";
    }

    responseHeaders.set("Content-Type", "application/json");
    return new Response(JSON.stringify({ type: "error", error: { type: errorType, message } }), {
      status: response.status,
      headers: responseHeaders,
    });
  }

  const contentType = response.headers.get("content-type") || "";

  if (contentType.includes("text/event-stream")) {
    if (!response.body) {
      responseHeaders.set("Content-Type", "application/json");
      return new Response(
        JSON.stringify({
          type: "error",
          error: { type: "api_error", message: "Empty upstream stream" },
        }),
        { status: 502, headers: responseHeaders },
      );
    }

    responseHeaders.set("Content-Type", "text/event-stream");
    responseHeaders.set("Cache-Control", "no-cache");
    responseHeaders.set("Connection", "keep-alive");
    responseHeaders.set("X-Accel-Buffering", "no");

    return new Response(
      response.body.pipeThrough(createOpenAIToAnthropicStream(targetModel, estimatedInputTokens)),
      { status: response.status, headers: responseHeaders },
    );
  }

  const data = await response.json();
  const anthropicResponse = openAIToAnthropic(data, targetModel);

  if (wantsStream) {
    responseHeaders.set("Content-Type", "text/event-stream");
    responseHeaders.set("Cache-Control", "no-cache");
    responseHeaders.set("Connection", "keep-alive");
    responseHeaders.set("X-Accel-Buffering", "no");
    return new Response(anthropicMessageToSSE(anthropicResponse), {
      status: response.status,
      headers: responseHeaders,
    });
  }

  responseHeaders.set("Content-Type", "application/json");
  return new Response(JSON.stringify(anthropicResponse), {
    status: response.status,
    headers: responseHeaders,
  });
}

// Bridge /v1/messages to OpenAI-compatible upstreams when no Anthropic
// provider is available for the requested model. Returns null when there is
// no usable OpenAI upstream so the caller can surface the original error.
