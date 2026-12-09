// Small helpers shared by the AI proxy routes for reading credentials and
// emitting provider-shaped JSON errors.

export type KeyHeaderPriority = "bearer" | "x-api-key";

/**
 * Reads a client key from `Authorization: Bearer ...` or `x-api-key`.
 * `priority` decides which header wins when both are present.
 */
export function getProvidedKey(
  request: Request,
  priority: KeyHeaderPriority = "bearer",
): string | null {
  const authHeader = request.headers.get("Authorization");
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const xApiKey = (request.headers.get("x-api-key") || "").trim();

  if (priority === "x-api-key") {
    return xApiKey || bearer || null;
  }
  return bearer || xApiKey || null;
}

export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/**
 * OpenAI-compatible error envelope. `param` is only included when explicitly
 * provided (the upstream model endpoints send `param: null`, the chat routes
 * omit it entirely).
 */
export function openaiError(
  status: number,
  message: string,
  type = "invalid_request_error",
  code?: string,
  param: string | null | undefined = undefined,
): Response {
  return jsonResponse(
    {
      error: {
        message,
        type,
        ...(param !== undefined ? { param } : {}),
        ...(code ? { code } : {}),
      },
    },
    status,
  );
}

/** Anthropic-compatible error envelope. */
export function anthropicError(
  status: number,
  message: string,
  type = "authentication_error",
): Response {
  return jsonResponse({ type: "error", error: { type, message } }, status);
}
