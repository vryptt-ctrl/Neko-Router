import { Elysia } from "elysia";
import { authMiddleware } from "../middleware/auth";
import { handleMcpPayload } from "../services/mcp/server";

// MCP Streamable HTTP endpoint. Stateless: POST carries one JSON-RPC message,
// GET/DELETE (SSE stream / session termination) are not supported.
export const mcpRoutes = new Elysia()
  .use(authMiddleware)
  .onBeforeHandle(({ isAdmin, apiKey, set }) => {
    if (!isAdmin && !apiKey) {
      set.status = 401;
      return {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32001, message: "Unauthorized" },
      };
    }
  })
  .post("/mcp", async ({ request, set }) => {
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      set.status = 400;
      return {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      };
    }

    const response = await handleMcpPayload(payload);

    // Notifications get no JSON-RPC response; the transport replies 202.
    if (response === null) {
      set.status = 202;
      return new Response(null, { status: 202 });
    }

    return response;
  })
  .get("/mcp", () => {
    return new Response("SSE stream is not supported. Use POST with JSON-RPC.", {
      status: 405,
      headers: { Allow: "POST" },
    });
  })
  .delete("/mcp", () => {
    return new Response("Sessions are not used by this stateless server.", {
      status: 405,
      headers: { Allow: "POST" },
    });
  });

// `authMiddleware` guards /mcp like every management route: a dashboard
// session, an admin JWT, or a Router Integration API key (nr-api-...).
