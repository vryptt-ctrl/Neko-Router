// The parity scenario: deterministic fixtures + request matrix.
//
// Setup steps create the same fixtures on both backends through the public
// management API. Matrix steps then exercise the documented API surface.
// Every step is executed on both sides; `--filter` only narrows what is
// compared, never what runs, so captures stay valid.

import type { Step } from "./types.ts";

export const OWNER = { username: "owner", password: "parity-owner-password" };
export const ADMIN = { username: "parity-admin", password: "parity-admin-password" };

export const MOCK_OPENAI_KEY = "sk-parity-openai-upstream";
export const MOCK_ANTHROPIC_KEY = "sk-ant-parity-anthropic-upstream";
export const CLIENT_KEY = "sk-neko-parity-client";
export const ROUTER_KEY = "nr-api-parity-router";

export interface Scenario {
  setup: Step[];
  matrix: Step[];
}

export function createScenario(options: { mockBaseUrl: string }): Scenario {
  const { mockBaseUrl } = options;

  const setup: Step[] = [
    {
      name: "setup.auth.status",
      group: "setup",
      method: "GET",
      path: "/api/auth/status",
      required: true,
    },
    {
      name: "setup.auth.setup",
      group: "setup",
      method: "POST",
      path: "/api/auth/setup",
      body: OWNER,
      required: true,
      capture: { ownerToken: "token", ownerUserId: "user.id" },
    },
    {
      name: "setup.auth.login",
      group: "setup",
      method: "POST",
      path: "/api/auth/login",
      body: OWNER,
      required: true,
      capture: { ownerToken: "token" },
    },
    {
      name: "setup.routerKey.create",
      group: "setup",
      method: "POST",
      path: "/api/router-keys",
      auth: "session",
      body: { name: "parity-router-key", customKey: ROUTER_KEY },
      required: true,
      capture: { routerKey: "key.key", routerKeyId: "key.id" },
    },
    {
      name: "setup.upstream.openai.create",
      group: "setup",
      method: "POST",
      path: "/api/upstreams",
      auth: "session",
      body: {
        provider: "openai",
        name: "parity-openai",
        apiKeys: [MOCK_OPENAI_KEY],
        baseUrl: `${mockBaseUrl}/v1`,
        weight: 1,
        models: [
          { id: "parity-gpt", name: "Parity GPT", enabled: true },
          { id: "parity-gpt-alt", name: "Parity GPT Alt", enabled: true },
        ],
      },
      required: true,
      capture: { openaiUpstreamId: "upstream.id" },
    },
    {
      name: "setup.upstream.anthropic.create",
      group: "setup",
      method: "POST",
      path: "/api/upstreams",
      auth: "session",
      body: {
        provider: "anthropic",
        name: "parity-anthropic",
        apiKeys: [MOCK_ANTHROPIC_KEY],
        baseUrl: mockBaseUrl,
        weight: 1,
        models: [{ id: "parity-claude", name: "Parity Claude", enabled: true }],
      },
      required: true,
      capture: { anthropicUpstreamId: "upstream.id" },
    },
    {
      name: "setup.clientKey.create",
      group: "setup",
      method: "POST",
      path: "/api/keys",
      auth: "session",
      body: {
        name: "parity-client",
        customKey: CLIENT_KEY,
        allowedProviders: ["{{openaiUpstreamId}}", "{{anthropicUpstreamId}}"],
      },
      required: true,
      capture: { clientKey: "key.key", clientKeyId: "key.id" },
    },
    {
      name: "setup.admin.settings",
      group: "setup",
      method: "POST",
      path: "/api/admin/settings/optimizations",
      auth: "session",
      body: {
        cacheEnabled: false,
        rtkCompression: false,
        cavemanMode: false,
        minifyPrompt: false,
        cacheTtlSeconds: 60,
        httpsOnly: false,
      },
      required: true,
    },
  ];

  const matrix: Step[] = [
    {
      name: "matrix.health",
      group: "matrix",
      method: "GET",
      path: "/health",
    },

    // --- auth -------------------------------------------------------------
    {
      name: "matrix.auth.status.session",
      group: "matrix",
      method: "GET",
      path: "/api/auth/status",
      auth: "session",
    },
    {
      name: "matrix.auth.me.session",
      group: "matrix",
      method: "GET",
      path: "/api/auth/me",
      auth: "session",
    },
    {
      name: "matrix.auth.me.anonymous",
      group: "matrix",
      method: "GET",
      path: "/api/auth/me",
      expectStatus: 401,
    },
    {
      name: "matrix.auth.me.invalidToken",
      group: "matrix",
      method: "GET",
      path: "/api/auth/me",
      headers: { Authorization: "Bearer not-a-real-token" },
      expectStatus: 401,
    },

    // --- users / invites --------------------------------------------------
    {
      name: "matrix.users.list",
      group: "matrix",
      method: "GET",
      path: "/api/users",
      auth: "session",
    },
    {
      name: "matrix.users.patch.self",
      group: "matrix",
      method: "PATCH",
      path: "/api/users/{{ownerUserId}}",
      auth: "session",
      body: { role: "admin" },
      expectStatus: 400,
    },
    {
      name: "matrix.invites.create",
      group: "matrix",
      method: "POST",
      path: "/api/invites",
      auth: "session",
      body: { role: "admin", expiresInHours: 48 },
      capture: { inviteId: "invite.id", inviteCode: "code" },
      normalize: { redactKeys: ["code"] },
    },
    {
      name: "matrix.invites.list",
      group: "matrix",
      method: "GET",
      path: "/api/invites",
      auth: "session",
      normalize: { redactKeys: ["code"] },
    },
    {
      name: "matrix.auth.register",
      group: "matrix",
      method: "POST",
      path: "/api/auth/register",
      body: { inviteCode: "{{inviteCode}}", ...ADMIN },
      storeCookie: false,
      capture: { adminUserId: "user.id", adminToken: "token" },
    },
    {
      name: "matrix.users.list.afterRegister",
      group: "matrix",
      method: "GET",
      path: "/api/users",
      auth: "session",
    },
    {
      name: "matrix.users.patch.admin",
      group: "matrix",
      method: "PATCH",
      path: "/api/users/{{adminUserId}}",
      auth: "session",
      body: { isActive: false },
    },
    {
      name: "matrix.users.delete.admin",
      group: "matrix",
      method: "DELETE",
      path: "/api/users/{{adminUserId}}",
      auth: "session",
    },
    {
      name: "matrix.invites.list.afterRegister",
      group: "matrix",
      method: "GET",
      path: "/api/invites",
      auth: "session",
      normalize: { redactKeys: ["code"] },
    },
    {
      name: "matrix.invites.create.second",
      group: "matrix",
      method: "POST",
      path: "/api/invites",
      auth: "session",
      body: { role: "admin", expiresInHours: 1 },
      capture: { secondInviteId: "invite.id" },
      normalize: { redactKeys: ["code"] },
    },
    {
      name: "matrix.invites.delete.second",
      group: "matrix",
      method: "DELETE",
      path: "/api/invites/{{secondInviteId}}",
      auth: "session",
    },

    // --- client keys ------------------------------------------------------
    {
      name: "matrix.keys.list",
      group: "matrix",
      method: "GET",
      path: "/api/keys",
      auth: "session",
    },
    {
      name: "matrix.keys.create.second",
      group: "matrix",
      method: "POST",
      path: "/api/keys",
      auth: "session",
      body: {
        name: "parity-second",
        customKey: "sk-neko-parity-second",
        allowedProviders: ["{{openaiUpstreamId}}"],
      },
      capture: { secondKeyId: "key.id" },
    },
    {
      name: "matrix.keys.patch.second",
      group: "matrix",
      method: "PATCH",
      path: "/api/keys/{{secondKeyId}}",
      auth: "session",
      body: { name: "parity-second-renamed", rateLimit: 12, tokenLimit: 1000 },
    },
    {
      name: "matrix.keys.rotate.second",
      group: "matrix",
      method: "POST",
      path: "/api/keys/{{secondKeyId}}/rotate",
      auth: "session",
      body: { customKey: "sk-neko-parity-second-rotated" },
    },
    {
      name: "matrix.keys.adjust.second",
      group: "matrix",
      method: "POST",
      path: "/api/keys/{{secondKeyId}}/adjust-quota",
      auth: "session",
      body: { deltaTokenLimit: 500, deltaUsedTokens: 10, setRateLimit: 60 },
    },
    {
      name: "matrix.keys.reset.second",
      group: "matrix",
      method: "POST",
      path: "/api/keys/{{secondKeyId}}/reset-quota",
      auth: "session",
    },
    {
      name: "matrix.keys.list.after",
      group: "matrix",
      method: "GET",
      path: "/api/keys",
      auth: "session",
    },
    {
      name: "matrix.keys.delete.second",
      group: "matrix",
      method: "DELETE",
      path: "/api/keys/{{secondKeyId}}",
      auth: "session",
    },
    {
      name: "matrix.keys.list.final",
      group: "matrix",
      method: "GET",
      path: "/api/keys",
      auth: "session",
    },

    // --- router integration keys -----------------------------------------
    {
      name: "matrix.routerKeys.list",
      group: "matrix",
      method: "GET",
      path: "/api/router-keys",
      auth: "session",
    },
    {
      name: "matrix.routerKeys.create.second",
      group: "matrix",
      method: "POST",
      path: "/api/router-keys",
      auth: "session",
      body: { name: "parity-router-second", customKey: "nr-api-parity-second" },
      capture: { secondRouterKeyId: "key.id" },
    },
    {
      name: "matrix.routerKeys.patch.second",
      group: "matrix",
      method: "PATCH",
      path: "/api/router-keys/{{secondRouterKeyId}}",
      auth: "session",
      body: { name: "parity-router-second-renamed", description: "rotated soon" },
    },
    {
      name: "matrix.routerKeys.rotate.second",
      group: "matrix",
      method: "POST",
      path: "/api/router-keys/{{secondRouterKeyId}}/rotate",
      auth: "session",
      body: { customKey: "nr-api-parity-second-rotated" },
    },
    {
      name: "matrix.routerKeys.list.after",
      group: "matrix",
      method: "GET",
      path: "/api/router-keys",
      auth: "session",
    },
    {
      name: "matrix.routerKeys.delete.second",
      group: "matrix",
      method: "DELETE",
      path: "/api/router-keys/{{secondRouterKeyId}}",
      auth: "session",
    },
    {
      name: "matrix.routerKeys.auth",
      group: "matrix",
      method: "GET",
      path: "/api/keys",
      auth: "router",
    },

    // --- upstreams --------------------------------------------------------
    {
      name: "matrix.upstreams.list",
      group: "matrix",
      method: "GET",
      path: "/api/upstreams",
      auth: "session",
    },
    {
      name: "matrix.upstreams.detail.openai",
      group: "matrix",
      method: "GET",
      path: "/api/upstreams/{{openaiUpstreamId}}",
      auth: "session",
    },
    {
      name: "matrix.upstreams.patch.openai",
      group: "matrix",
      method: "PATCH",
      path: "/api/upstreams/{{openaiUpstreamId}}",
      auth: "session",
      body: { weight: 2 },
    },
    {
      name: "matrix.upstreams.toggle.openai.off",
      group: "matrix",
      method: "POST",
      path: "/api/upstreams/{{openaiUpstreamId}}/models/toggle",
      auth: "session",
      body: { modelId: "parity-gpt-alt", enabled: false },
    },
    {
      name: "matrix.upstreams.toggle.openai.on",
      group: "matrix",
      method: "POST",
      path: "/api/upstreams/{{openaiUpstreamId}}/models/toggle",
      auth: "session",
      body: { modelId: "parity-gpt-alt", enabled: true },
    },
    {
      name: "matrix.upstreams.create.disposable",
      group: "matrix",
      method: "POST",
      path: "/api/upstreams",
      auth: "session",
      body: {
        provider: "openai",
        name: "parity-disposable",
        apiKeys: ["sk-parity-disposable-upstream"],
        baseUrl: `${mockBaseUrl}/v1`,
        models: [],
      },
      capture: { disposableUpstreamId: "upstream.id" },
    },
    {
      name: "matrix.upstreams.delete.disposable",
      group: "matrix",
      method: "DELETE",
      path: "/api/upstreams/{{disposableUpstreamId}}",
      auth: "session",
    },
    {
      name: "matrix.upstreams.list.final",
      group: "matrix",
      method: "GET",
      path: "/api/upstreams",
      auth: "session",
    },

    // --- models -----------------------------------------------------------
    {
      name: "matrix.models.list",
      group: "matrix",
      method: "GET",
      path: "/api/models",
      auth: "session",
    },
    {
      name: "matrix.models.list.scoped",
      group: "matrix",
      method: "GET",
      path: "/api/models?keyId={{clientKeyId}}",
      auth: "session",
    },
    {
      name: "matrix.v1.models.public",
      group: "matrix",
      method: "GET",
      path: "/v1/models",
    },
    {
      name: "matrix.v1.models.client",
      group: "matrix",
      method: "GET",
      path: "/v1/models",
      auth: "client",
    },
    {
      name: "matrix.v1.models.invalidKey",
      group: "matrix",
      method: "GET",
      path: "/v1/models",
      headers: { Authorization: "Bearer not-a-real-client-key" },
      expectStatus: 401,
    },
    {
      name: "matrix.v1.models.status",
      group: "matrix",
      method: "GET",
      path: "/v1/models/status",
    },

    // --- admin settings ---------------------------------------------------
    {
      name: "matrix.admin.settings.get",
      group: "matrix",
      method: "GET",
      path: "/api/admin/settings/optimizations",
      auth: "session",
    },
    {
      name: "matrix.admin.settings.update",
      group: "matrix",
      method: "POST",
      path: "/api/admin/settings/optimizations",
      auth: "session",
      body: {
        cacheEnabled: false,
        rtkCompression: false,
        cavemanMode: false,
        minifyPrompt: false,
        cacheTtlSeconds: 120,
        httpsOnly: false,
      },
    },
    {
      name: "matrix.admin.cache.clear",
      group: "matrix",
      method: "POST",
      path: "/api/admin/cache/clear",
      auth: "session",
    },

    // --- proxy (native OpenAI / Anthropic upstreams) ----------------------
    {
      name: "matrix.chat.nonstream",
      group: "matrix",
      method: "POST",
      path: "/v1/chat/completions",
      auth: "client",
      body: {
        model: "parity-gpt",
        messages: [{ role: "user", content: "Hello parity" }],
        temperature: 0,
      },
    },
    {
      name: "matrix.chat.stream",
      group: "matrix",
      method: "POST",
      path: "/v1/chat/completions",
      auth: "client",
      stream: true,
      body: {
        model: "parity-gpt",
        messages: [{ role: "user", content: "Hello parity stream" }],
        stream: true,
        temperature: 0,
      },
    },
    {
      name: "matrix.messages.nonstream",
      group: "matrix",
      method: "POST",
      path: "/v1/messages",
      auth: "client-x",
      body: {
        model: "parity-claude",
        max_tokens: 64,
        messages: [{ role: "user", content: "Hello Claude parity" }],
      },
    },
    {
      name: "matrix.messages.stream",
      group: "matrix",
      method: "POST",
      path: "/v1/messages",
      auth: "client-x",
      stream: true,
      body: {
        model: "parity-claude",
        max_tokens: 64,
        stream: true,
        messages: [{ role: "user", content: "Hello Claude parity stream" }],
      },
    },
    {
      name: "matrix.messages.countTokens",
      group: "matrix",
      method: "POST",
      path: "/v1/messages/count_tokens",
      auth: "client-x",
      body: {
        model: "parity-claude",
        max_tokens: 64,
        messages: [{ role: "user", content: "Count these tokens" }],
      },
    },

    // --- MCP JSON-RPC ------------------------------------------------------
    {
      name: "matrix.mcp.initialize",
      group: "matrix",
      method: "POST",
      path: "/mcp",
      auth: "router",
      body: {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "parity", version: "1.0.0" },
        },
      },
    },
    {
      name: "matrix.mcp.toolsList",
      group: "matrix",
      method: "POST",
      path: "/mcp",
      auth: "router",
      body: { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
      // The Rust rewrite intentionally exposes a superset of the legacy tool
      // registry and adds MCP annotations plus stricter JSON Schemas. Compare
      // the shared legacy tools by name and description, order-insensitively.
      normalize: {
        sortArrays: ["tools"],
        ignoreKeys: ["annotations", "inputSchema"],
        keepArrayItems: {
          tools: [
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
          ],
        },
      },
    },

    // --- telemetry (after the proxy traffic has been flushed) -------------
    {
      name: "matrix.telemetry.active",
      group: "matrix",
      method: "GET",
      path: "/api/telemetry/active",
      auth: "session",
      // Give async telemetry writers time to flush before reading aggregates.
      settleMs: 1200,
    },
    {
      name: "matrix.telemetry.stats",
      group: "matrix",
      method: "GET",
      path: "/api/telemetry/stats?hours=24",
      auth: "session",
      normalize: { sortArrays: ["modelStats"] },
    },
    {
      name: "matrix.telemetry.logs",
      group: "matrix",
      method: "GET",
      path: "/api/telemetry/logs?limit=50",
      auth: "session",
      // Same-millisecond rows have no stable order; compare them as a set.
      normalize: { sortArrays: ["logs"] },
    },
    {
      name: "matrix.telemetry.toolLogs",
      group: "matrix",
      method: "GET",
      path: "/api/telemetry/tool-logs?limit=50",
      auth: "session",
    },
  ];

  return { setup, matrix };
}
