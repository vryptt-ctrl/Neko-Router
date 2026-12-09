import { afterEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../src/db";
import { apiKeys, modelAliases } from "../src/db/schema";
import { mcpRoutes } from "../src/routes/mcp";
import { handleMcpMessage } from "../src/services/mcp/server";

afterEach(() => {
  db.delete(modelAliases).where(eq(modelAliases.alias, "mcp-alias")).run();
});

const request = (method: string, params?: Record<string, unknown>, id: string | number = 1) => ({
  jsonrpc: "2.0" as const,
  id,
  method,
  ...(params ? { params } : {}),
});

describe("MCP dispatcher", () => {
  test("initialize reports protocol version, tools capability and server info", async () => {
    const res: any = await handleMcpMessage(request("initialize"));
    expect(res.result.protocolVersion).toBe("2025-06-18");
    expect(res.result.capabilities).toEqual({ tools: {} });
    expect(res.result.serverInfo.name).toBe("neko-router");
  });

  test("notifications produce no response", async () => {
    expect(
      await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }),
    ).toBeNull();
  });

  test("ping returns an empty result", async () => {
    const res: any = await handleMcpMessage(request("ping"));
    expect(res.result).toEqual({});
  });

  test("tools/list exposes named tools with input schemas", async () => {
    const res: any = await handleMcpMessage(request("tools/list"));
    const names = res.result.tools.map((tool: any) => tool.name);
    for (const expected of [
      "search_web",
      "fetch_url",
      "list_models",
      "model_status",
      "telemetry_stats",
      "list_client_keys",
      "list_upstreams",
      "list_router_keys",
      "list_model_aliases",
      "create_model_alias",
      "delete_model_alias",
    ]) {
      expect(names).toContain(expected);
    }
    for (const tool of res.result.tools) {
      expect(tool.inputSchema.type).toBe("object");
    }
  });

  test("tools/call creates and lists model aliases", async () => {
    const created: any = await handleMcpMessage(
      request("tools/call", {
        name: "create_model_alias",
        arguments: { alias: "mcp-alias", target: "gpt-4o" },
      }),
    );
    expect(created.result.isError).toBeUndefined();
    expect(created.result.content[0].type).toBe("text");
    expect(created.result.content[0].text).toContain("mcp-alias");

    const listed: any = await handleMcpMessage(
      request("tools/call", { name: "list_model_aliases", arguments: {} }),
    );
    expect(listed.result.content[0].text).toContain("mcp-alias");
  });

  test("unknown tools and methods return JSON-RPC errors", async () => {
    const unknownTool: any = await handleMcpMessage(
      request("tools/call", { name: "nope", arguments: {} }),
    );
    expect(unknownTool.error.code).toBe(-32602);

    const unknownMethod: any = await handleMcpMessage(request("does/not/exist"));
    expect(unknownMethod.error.code).toBe(-32601);
  });

  test("invalid messages return -32600", async () => {
    const res: any = await handleMcpMessage({ hello: "world" });
    expect(res.error.code).toBe(-32600);
    expect(res.id).toBeNull();
  });

  test("tool execution failures are reported with isError", async () => {
    const missingQuery: any = await handleMcpMessage(
      request("tools/call", { name: "search_web", arguments: {} }),
    );
    expect(missingQuery.result.isError).toBe(true);

    const badUrl: any = await handleMcpMessage(
      request("tools/call", { name: "fetch_url", arguments: { url: "not-a-url" } }),
    );
    expect(badUrl.result.isError).toBe(true);
  });
});

describe("MCP route", () => {
  const routerKey = "nr-api-mcp-test";

  test("requires authentication", async () => {
    const res = await mcpRoutes.handle(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request("initialize")),
      }),
    );
    expect(res.status).toBe(401);
  });

  test("accepts a router API key and answers initialize", async () => {
    db.insert(apiKeys)
      .values({ id: "ak_mcp_test", name: "mcp test", key: routerKey, createdAt: Date.now() })
      .run();

    const res = await mcpRoutes.handle(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": routerKey },
        body: JSON.stringify(request("initialize", undefined, "init-1")),
      }),
    );
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.id).toBe("init-1");
    expect(body.result.serverInfo.name).toBe("neko-router");
  });

  test("replies 202 to notifications", async () => {
    const res = await mcpRoutes.handle(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": routerKey },
        body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      }),
    );
    expect(res.status).toBe(202);
  });

  test("rejects malformed JSON with a parse error", async () => {
    const res = await mcpRoutes.handle(
      new Request("http://localhost/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": routerKey },
        body: "{not-json",
      }),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).error.code).toBe(-32700);
  });

  test("GET /mcp is not supported", async () => {
    const res = await mcpRoutes.handle(
      new Request("http://localhost/mcp", { headers: { "x-api-key": routerKey } }),
    );
    expect(res.status).toBe(405);
  });
});
