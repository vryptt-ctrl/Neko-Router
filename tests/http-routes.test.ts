import { describe, expect, test } from "bun:test";
import { db } from "../src/db";
import { clientKeys } from "../src/db/schema";
import { authRoutes } from "../src/routes/auth";
import { proxyRoutes } from "../src/routes/proxy";

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`http://localhost${path}`, init);
}

function jsonRequest(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("proxy routes (public surface)", () => {
  test("GET /v1 returns the gateway directory", async () => {
    const res = await proxyRoutes.handle(request("/v1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.gateway).toBe("Neko-Router");
    expect(Array.isArray(body.endpoints)).toBe(true);
  });

  test("GET /v1/models without a key lists public models", async () => {
    const res = await proxyRoutes.handle(request("/v1/models"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ object: "list", data: [] });
  });

  test("GET /models alias behaves like /v1/models", async () => {
    const res = await proxyRoutes.handle(request("/models"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ object: "list", data: [] });
  });

  test("POST /v1/chat/completions without a key returns an OpenAI-shaped 401", async () => {
    const res = await proxyRoutes.handle(jsonRequest("/v1/chat/completions", { messages: [] }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.type).toBe("invalid_request_error");
    expect(body.error.code).toBe("invalid_api_key");
  });

  test("POST /v1/messages without a key returns an Anthropic-shaped 401", async () => {
    const res = await proxyRoutes.handle(jsonRequest("/v1/messages", { messages: [] }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.type).toBe("error");
    expect(body.error.type).toBe("authentication_error");
  });

  test("POST /v1/messages/count_tokens validates the client key and estimates tokens", async () => {
    const key = "sk-neko-integration-test-key";
    db.insert(clientKeys)
      .values({ id: "ck_integration", name: "integration", key, createdAt: Date.now() })
      .run();

    const unauthorized = await proxyRoutes.handle(
      jsonRequest("/v1/messages/count_tokens", { messages: [] }),
    );
    expect(unauthorized.status).toBe(401);

    const res = await proxyRoutes.handle(
      jsonRequest(
        "/v1/messages/count_tokens",
        {
          model: "claude",
          messages: [{ role: "user", content: "hello world" }],
        },
        { "x-api-key": key },
      ),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.input_tokens).toBeGreaterThan(0);
  });
});

describe("auth routes", () => {
  test("GET /api/auth/status reports setup state on a fresh database", async () => {
    const res = await authRoutes.handle(request("/api/auth/status"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.setupRequired).toBe(true);
    expect(body.authenticated).toBe(false);
    expect(body.user).toBeNull();
  });

  test("GET /api/auth/me is unauthorized without a session", async () => {
    const res = await authRoutes.handle(request("/api/auth/me"));
    expect(res.status).toBe(401);
  });
});
