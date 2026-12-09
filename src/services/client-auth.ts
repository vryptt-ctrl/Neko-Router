import type { ClientKey } from "../db/schema";
import { anthropicError, getProvidedKey, openaiError } from "../lib/http";
import { validateClientKey } from "./auth";

export type ClientAuthFormat = "openai" | "anthropic";

export interface ClientAuthResult {
  clientKey: ClientKey | null;
  error: Response | null;
}

export interface ClientAuthOptions {
  /** When false, a missing key is allowed (public endpoints). */
  required?: boolean;
  /** Override the invalid-key message (e.g. /v1/models uses its own text). */
  invalidMessage?: string;
  /** Include this `param` field in OpenAI-shaped invalid-key errors. */
  invalidParam?: string | null;
}

/**
 * Authenticates a `sk-neko-...` client key from the request headers.
 * Returns either the key record or a ready-to-send provider-shaped error.
 */
export async function authenticateClientKey(
  request: Request,
  format: ClientAuthFormat,
  options: ClientAuthOptions = {},
): Promise<ClientAuthResult> {
  const required = options.required !== false;
  const key = getProvidedKey(request, format === "anthropic" ? "x-api-key" : "bearer");

  if (!key) {
    if (!required) return { clientKey: null, error: null };
    return {
      clientKey: null,
      error:
        format === "anthropic"
          ? anthropicError(
              401,
              "Missing API key. Pass your Neko-Router key via 'x-api-key: <key>' or 'Authorization: Bearer <key>'.",
            )
          : openaiError(
              401,
              "Missing API key. Pass your Neko-Router key via 'Authorization: Bearer <key>' or 'x-api-key: <key>'.",
              "invalid_request_error",
              "invalid_api_key",
            ),
    };
  }

  const clientKey = await validateClientKey(key);
  if (!clientKey) {
    const message = options.invalidMessage || "Invalid or inactive Neko-Router API key.";
    return {
      clientKey: null,
      error:
        format === "anthropic"
          ? anthropicError(401, message)
          : openaiError(
              401,
              message,
              "invalid_request_error",
              "invalid_api_key",
              options.invalidParam,
            ),
    };
  }

  return { clientKey, error: null };
}
