// MCP tool registry. Every tool wraps an existing service so the MCP surface
// stays thin and consistent with the rest of the gateway.

import { db } from "../../db";
import { apiKeys, clientKeys, upstreamKeys } from "../../db/schema";
import { deleteModelAlias, listModelAliases, upsertModelAlias } from "../model-aliases";
import { getAvailableModelsList } from "../model-catalog";
import { getModelMetrics24h, getTelemetryStats } from "../telemetry";
import { fetchWebPage } from "../tools/fetch";
import { searchDuckDuckGo } from "../tools/search";

export interface McpToolResult {
  text: string;
  isError?: boolean;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => Promise<McpToolResult>;
}

const objectSchema = (
  properties: Record<string, unknown>,
  required: string[] = [],
): Record<string, unknown> => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

const json = (value: unknown): string => JSON.stringify(value, null, 2);

const maskKey = (key: string): string => {
  const trimmed = (key || "").trim();
  if (trimmed.length <= 8) return "******";
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
};

const asString = (args: Record<string, unknown>, name: string): string | undefined =>
  typeof args[name] === "string" ? (args[name] as string) : undefined;

const asNumber = (args: Record<string, unknown>, name: string): number | undefined => {
  const value = args[name];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
};

export const mcpTools: McpTool[] = [
  {
    name: "search_web",
    description: "Search the web and return { title, url, snippet } results.",
    inputSchema: objectSchema(
      {
        query: { type: "string", description: "Search query" },
        maxResults: { type: "number", minimum: 1, maximum: 20, description: "Default 5" },
      },
      ["query"],
    ),
    handler: async (args) => {
      const query = asString(args, "query");
      if (!query?.trim()) return { text: "query is required", isError: true };
      const result = await searchDuckDuckGo(query, asNumber(args, "maxResults") ?? 5);
      return { text: json(result) };
    },
  },
  {
    name: "fetch_url",
    description: "Fetch a URL and extract readable text (HTML, JSON, XML or plain text).",
    inputSchema: objectSchema(
      {
        url: { type: "string", description: "Absolute http(s) URL" },
        maxChars: { type: "number", minimum: 500, maximum: 100000 },
      },
      ["url"],
    ),
    handler: async (args) => {
      const url = asString(args, "url");
      if (!url?.trim()) return { text: "url is required", isError: true };
      const result = await fetchWebPage(url, asNumber(args, "maxChars"));
      return { text: json(result) };
    },
  },
  {
    name: "list_models",
    description: "List the models exposed by the router with provider and status.",
    inputSchema: objectSchema({}),
    handler: async () => {
      const models = await getAvailableModelsList(null);
      return {
        text: json(
          models.map((m: any) => ({
            id: m.id,
            name: m.name,
            provider: m.provider,
            status: m.status,
            context_window: m.context_window,
          })),
        ),
      };
    },
  },
  {
    name: "model_status",
    description: "24-hour health, latency and TPS metrics per model.",
    inputSchema: objectSchema({
      model: { type: "string", description: "Optional model id filter" },
    }),
    handler: async (args) => {
      const filter = asString(args, "model")?.toLowerCase();
      const metrics = getModelMetrics24h();
      const entries = Array.from(metrics.entries())
        .filter(([model]) => !filter || model.toLowerCase().includes(filter))
        .map(([, stat]) => stat);
      return { text: json(entries) };
    },
  },
  {
    name: "telemetry_stats",
    description: "Aggregated request, token and cost statistics for a time window.",
    inputSchema: objectSchema({
      hours: { type: "number", minimum: 0, description: "0 or omitted = all time" },
    }),
    handler: async (args) => {
      const hours = asNumber(args, "hours");
      const stats = getTelemetryStats(
        hours === undefined
          ? undefined
          : hours <= 0
            ? { all: true }
            : { timeRangeMs: hours * 3600_000 },
      );
      return { text: json(stats) };
    },
  },
  {
    name: "list_client_keys",
    description: "List AI proxy secret keys with masked values, quotas and status.",
    inputSchema: objectSchema({}),
    handler: async () => {
      const rows = db.select().from(clientKeys).all();
      return {
        text: json(
          rows.map((k) => ({
            id: k.id,
            name: k.name,
            key: maskKey(k.key),
            isActive: Boolean(k.isActive),
            tokenLimit: k.tokenLimit,
            usedTokens: k.usedTokens,
            rateLimit: k.rateLimit,
            allowedProviders: k.allowedProviders,
          })),
        ),
      };
    },
  },
  {
    name: "list_upstreams",
    description: "List upstream providers with masked credentials.",
    inputSchema: objectSchema({}),
    handler: async () => {
      const rows = db.select().from(upstreamKeys).all();
      return {
        text: json(
          rows.map((u) => ({
            id: u.id,
            provider: u.provider,
            name: u.name,
            prefix: u.prefix,
            baseUrl: u.baseUrl,
            isActive: Boolean(u.isActive),
            followUpstream: Boolean(u.followUpstream),
            roundRobin: Boolean(u.roundRobin),
            weight: u.weight,
            apiKey: maskKey(u.apiKey),
          })),
        ),
      };
    },
  },
  {
    name: "list_router_keys",
    description: "List router integration API keys (masked).",
    inputSchema: objectSchema({}),
    handler: async () => {
      const rows = db.select().from(apiKeys).all();
      return {
        text: json(
          rows.map((k) => ({
            id: k.id,
            name: k.name,
            key: maskKey(k.key),
            isActive: Boolean(k.isActive),
            lastUsedAt: k.lastUsedAt,
          })),
        ),
      };
    },
  },
  {
    name: "list_model_aliases",
    description: "List public model aliases and their targets.",
    inputSchema: objectSchema({}),
    handler: async () => ({ text: json(listModelAliases()) }),
  },
  {
    name: "create_model_alias",
    description: "Create or update a public model alias pointing at a real model id.",
    inputSchema: objectSchema(
      {
        alias: { type: "string", description: "Public name, e.g. fast-chat" },
        target: { type: "string", description: "Real model id" },
        description: { type: "string" },
      },
      ["alias", "target"],
    ),
    handler: async (args) => {
      const alias = asString(args, "alias");
      const target = asString(args, "target");
      if (!alias || !target) return { text: "alias and target are required", isError: true };
      const result = upsertModelAlias({
        alias,
        target,
        description: asString(args, "description"),
      });
      return result.success
        ? { text: json(result.alias) }
        : { text: result.error || "Failed to create alias", isError: true };
    },
  },
  {
    name: "delete_model_alias",
    description: "Delete a public model alias.",
    inputSchema: objectSchema({ alias: { type: "string" } }, ["alias"]),
    handler: async (args) => {
      const alias = asString(args, "alias");
      if (!alias) return { text: "alias is required", isError: true };
      const deleted = deleteModelAlias(alias);
      return deleted
        ? { text: `Alias "${alias}" deleted` }
        : { text: `Alias "${alias}" not found`, isError: true };
    },
  },
];

export function findMcpTool(name: string): McpTool | undefined {
  return mcpTools.find((tool) => tool.name === name);
}
