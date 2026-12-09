import { describe, expect, test } from "bun:test";
import { db } from "../src/db";
import { clientKeys } from "../src/db/schema";
import { anthropicError, getProvidedKey, openaiError } from "../src/lib/http";
import { authenticateClientKey } from "../src/services/client-auth";

function request(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/v1/chat/completions", { headers });
}

describe("getProvidedKey", () => {
  test("prefers the bearer token by default", () => {
    expect(
      getProvidedKey(request({ Authorization: "Bearer from-header", "x-api-key": "from-x" })),
    ).toBe("from-header");
  });

  test("prefers x-api-key when asked (Anthropic clients)", () => {
    expect(
      getProvidedKey(
        request({ Authorization: "Bearer from-header", "x-api-key": "from-x" }),
        "x-api-key",
      ),
    ).toBe("from-x");
  });

  test("falls back to the other header and trims whitespace", () => {
    expect(getProvidedKey(request({ "x-api-key": "  only-x  " }))).toBe("only-x");
    expect(
      getProvidedKey(request({ Authorization: "Bearer   ", "x-api-key": "x" }), "bearer"),
    ).toBe("x");
  });

  test("returns null when neither header is present", () => {
    expect(getProvidedKey(request())).toBeNull();
  });
});

describe("error envelopes", () => {
  test("openaiError omits param and code when not provided", async () => {
    const res = openaiError(400, "bad request");
    expect(res.status).toBe(400);
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(await res.json()).toEqual({
      error: { message: "bad request", type: "invalid_request_error" },
    });
  });

  test("openaiError includes param (even null) and code when provided", async () => {
    const res = openaiError(401, "nope", "invalid_request_error", "invalid_api_key", null);
    expect(await res.json()).toEqual({
      error: {
        message: "nope",
        type: "invalid_request_error",
        param: null,
        code: "invalid_api_key",
      },
    });
  });

  test("anthropicError uses the Anthropic envelope", async () => {
    const res = anthropicError(401, "missing key");
    expect(await res.json()).toEqual({
      type: "error",
      error: { type: "authentication_error", message: "missing key" },
    });
  });
});

describe("authenticateClientKey", () => {
  const key = "sk-neko-http-helper-test";

  test("returns an OpenAI-shaped 401 when the key is missing", async () => {
    const { clientKey, error } = await authenticateClientKey(request(), "openai");
    expect(clientKey).toBeNull();
    expect(error?.status).toBe(401);
    expect((await error!.json()).error.code).toBe("invalid_api_key");
  });

  test("returns an Anthropic-shaped 401 when the key is missing", async () => {
    const { error } = await authenticateClientKey(request(), "anthropic");
    expect(error?.status).toBe(401);
    expect((await error!.json()).type).toBe("error");
  });

  test("allows anonymous access when not required", async () => {
    const { clientKey, error } = await authenticateClientKey(request(), "openai", {
      required: false,
    });
    expect(clientKey).toBeNull();
    expect(error).toBeNull();
  });

  test("rejects unknown keys with the custom message and param", async () => {
    const { error } = await authenticateClientKey(
      request({ Authorization: "Bearer unknown" }),
      "openai",
      { invalidMessage: "Invalid API key provided", invalidParam: null },
    );
    expect(error?.status).toBe(401);
    expect(await error!.json()).toEqual({
      error: {
        message: "Invalid API key provided",
        type: "invalid_request_error",
        param: null,
        code: "invalid_api_key",
      },
    });
  });

  test("accepts a valid key from the database", async () => {
    db.insert(clientKeys)
      .values({ id: "ck_http_helper", name: "http helper", key, createdAt: Date.now() })
      .run();

    const { clientKey, error } = await authenticateClientKey(
      request({ Authorization: `Bearer ${key}` }),
      "openai",
    );
    expect(error).toBeNull();
    expect(clientKey?.id).toBe("ck_http_helper");
  });
});
