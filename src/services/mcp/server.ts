// MCP (Model Context Protocol) server over Streamable HTTP, stateless.
// Implements the JSON-RPC surface: initialize, ping, tools/list, tools/call.

import { findMcpTool, mcpTools } from "./tools";
import {
  INTERNAL_ERROR,
  INVALID_PARAMS,
  INVALID_REQUEST,
  isJsonRpcRequest,
  type JsonRpcResponse,
  METHOD_NOT_FOUND,
} from "./types";

export const MCP_PROTOCOL_VERSION = "2025-06-18";
export const MCP_SERVER_INFO = { name: "neko-router", version: "1.0.0" };

function ok(id: string | number, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function fail(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

/**
 * Handles one JSON-RPC message.
 * Returns null for notifications (no response must be sent).
 */
export async function handleMcpMessage(message: unknown): Promise<JsonRpcResponse | null> {
  if (!isJsonRpcRequest(message)) {
    return fail(null, INVALID_REQUEST, "Invalid Request");
  }

  const { id, method, params } = message;
  const isNotification = id === undefined;

  if (isNotification) {
    // Only notifications/initialized is defined; ignore anything else silently.
    return null;
  }

  switch (method) {
    case "initialize":
      return ok(id, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: MCP_SERVER_INFO,
        instructions:
          "Neko-Router gateway. Use tools to inspect models, keys, upstreams, aliases and telemetry, or to search the web.",
      });

    case "ping":
      return ok(id, {});

    case "tools/list":
      return ok(id, {
        tools: mcpTools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
      });

    case "tools/call": {
      const name = params?.name;
      if (typeof name !== "string") {
        return fail(id, INVALID_PARAMS, "tools/call requires a tool name");
      }
      const tool = findMcpTool(name);
      if (!tool) {
        return fail(id, INVALID_PARAMS, `Unknown tool: ${name}`);
      }

      const args =
        params?.arguments && typeof params.arguments === "object"
          ? (params.arguments as Record<string, unknown>)
          : {};

      try {
        const result = await tool.handler(args);
        return ok(id, {
          content: [{ type: "text", text: result.text }],
          ...(result.isError ? { isError: true } : {}),
        });
      } catch (error: any) {
        // Tool execution failures are reported in the result, not as protocol errors.
        return ok(id, {
          content: [{ type: "text", text: error?.message || "Tool execution failed" }],
          isError: true,
        });
      }
    }

    default:
      return fail(id, METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}

/** Convenience wrapper used by the HTTP route and tests. */
export async function handleMcpPayload(payload: unknown): Promise<JsonRpcResponse | null> {
  try {
    return await handleMcpMessage(payload);
  } catch (error: any) {
    return fail(null, INTERNAL_ERROR, error?.message || "Internal error");
  }
}
