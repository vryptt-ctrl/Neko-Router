import { Elysia, t } from "elysia";
import { authMiddleware } from "../../middleware/auth";
import {
  ANTIGRAVITY_CONFIG,
  buildAntigravityAuthUrl,
  exchangeAntigravityCode,
} from "../../services/antigravity";
import {
  buildCodexAuthUrl,
  CODEX_CONFIG,
  exchangeCodexCode,
  extractCodexJwtClaims,
  generatePkce,
  getCodexSession,
  removeCodexSession,
  startCodexCallbackServer,
} from "../../services/codex";
import { pollGitHubDeviceToken, requestGitHubDeviceCode } from "../../services/copilot";
import { generateRandomAlias } from "../../services/upstream-utils";

// OAuth / device-code flows for Copilot, Antigravity and Codex providers.
export const upstreamOAuthRoutes = new Elysia({ prefix: "/api/upstreams" })
  .use(authMiddleware)
  .onBeforeHandle(({ isAdmin, apiKey, set }) => {
    if (!isAdmin && !apiKey) {
      set.status = 401;
      return { error: "Unauthorized access to upstream keys" };
    }
  })
  .get("/generate-alias", () => {
    return { alias: generateRandomAlias() };
  })
  .post("/copilot/device-code", async ({ set }) => {
    try {
      const data = await requestGitHubDeviceCode();
      return { success: true, ...data };
    } catch (err: any) {
      set.status = 500;
      return { success: false, error: err?.message || "Failed to initiate GitHub device code" };
    }
  })
  .post(
    "/copilot/poll-token",
    async ({ body, set }) => {
      const { deviceCode } = body;
      if (!deviceCode) {
        set.status = 400;
        return { status: "error", error: "deviceCode is required" };
      }
      const res = await pollGitHubDeviceToken(deviceCode);
      return res;
    },
    {
      body: t.Object({
        deviceCode: t.String(),
      }),
    },
  )
  .post(
    "/antigravity/auth-url",
    async ({ body, set }) => {
      try {
        const redirectUri =
          body?.redirectUri ||
          ANTIGRAVITY_CONFIG.REDIRECT_URI ||
          "http://localhost:51121/oauth-callback";
        const state = `ag_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const authUrl = buildAntigravityAuthUrl(redirectUri, state);
        return { success: true, authUrl, state, redirectUri };
      } catch (err: any) {
        set.status = 500;
        return {
          success: false,
          error: err?.message || "Failed to generate Antigravity authorization URL",
        };
      }
    },
    {
      body: t.Optional(
        t.Object({
          redirectUri: t.Optional(t.String()),
        }),
      ),
    },
  )
  .post(
    "/antigravity/exchange",
    async ({ body, set }) => {
      try {
        const { code, redirectUri } = body;
        if (!code) {
          set.status = 400;
          return { success: false, error: "Authorization code is required" };
        }
        const data = await exchangeAntigravityCode(
          code.trim(),
          redirectUri || ANTIGRAVITY_CONFIG.REDIRECT_URI || "http://localhost:51121/oauth-callback",
        );
        return { success: true, ...data };
      } catch (err: any) {
        set.status = 500;
        return {
          success: false,
          error: err?.message || "Failed to exchange Antigravity authorization code",
        };
      }
    },
    {
      body: t.Object({
        code: t.String(),
        redirectUri: t.Optional(t.String()),
      }),
    },
  )
  .post("/codex/auth-url", async ({ set }) => {
    try {
      const { codeVerifier, codeChallenge } = generatePkce();
      const state = `cx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const authUrl = buildCodexAuthUrl(state, codeChallenge);

      // Start local callback listener on port 1455
      const serverResult = startCodexCallbackServer({
        state,
        codeVerifier,
        redirectUri: CODEX_CONFIG.REDIRECT_URI,
        status: "pending",
        createdAt: Date.now(),
      });

      return {
        success: true,
        authUrl,
        state,
        codeVerifier,
        localPort: serverResult.port,
        serverRunning: serverResult.success,
      };
    } catch (err: any) {
      set.status = 500;
      return {
        success: false,
        error: err?.message || "Failed to generate OpenAI Codex authorization URL",
      };
    }
  })
  .get(
    "/codex/status",
    ({ query: { state }, set }) => {
      if (!state) {
        set.status = 400;
        return { success: false, error: "State parameter is required" };
      }
      const session = getCodexSession(state);
      if (!session) {
        return { success: false, status: "expired", error: "Session expired" };
      }
      if (session.status === "done") {
        removeCodexSession(state);
        return { success: true, status: "done", result: session.result };
      }
      if (session.status === "error") {
        removeCodexSession(state);
        return { success: false, status: "error", error: session.error };
      }
      return { success: true, status: "pending" };
    },
    {
      query: t.Object({
        state: t.String(),
      }),
    },
  )
  .post(
    "/codex/exchange",
    async ({ body, set }) => {
      try {
        const { code, codeVerifier, redirectUri } = body;
        if (!code) {
          set.status = 400;
          return { success: false, error: "Authorization code or callback URL is required" };
        }

        // Clean code: if user pasted full redirect URL like http://localhost:1455/auth/callback?code=...
        let cleanCode = code.trim();
        if (cleanCode.includes("code=")) {
          try {
            const parsed = new URL(cleanCode, "http://localhost");
            cleanCode = parsed.searchParams.get("code") || cleanCode;
          } catch {
            const match = cleanCode.match(/[?&]code=([^&]+)/);
            if (match && match[1]) cleanCode = decodeURIComponent(match[1]);
          }
        }

        const data = await exchangeCodexCode(
          cleanCode,
          codeVerifier.trim(),
          redirectUri || CODEX_CONFIG.REDIRECT_URI,
        );
        return { success: true, ...data };
      } catch (err: any) {
        set.status = 500;
        return {
          success: false,
          error: err?.message || "Failed to exchange OpenAI Codex authorization code",
        };
      }
    },
    {
      body: t.Object({
        code: t.String(),
        codeVerifier: t.String(),
        redirectUri: t.Optional(t.String()),
      }),
    },
  )
  .post(
    "/codex/import-token",
    async ({ body, set }) => {
      try {
        const { accessToken } = body;
        if (!accessToken || !accessToken.trim()) {
          set.status = 400;
          return { success: false, error: "Access token is required" };
        }
        const token = accessToken.trim();
        const claims = extractCodexJwtClaims(token);
        return {
          success: true,
          accessToken: token,
          email: claims.email,
          name: claims.name,
          chatgptAccountId: claims.chatgptAccountId,
          chatgptPlanType: claims.chatgptPlanType,
          expiresAt: claims.exp,
        };
      } catch (err: any) {
        set.status = 500;
        return { success: false, error: err?.message || "Failed to import ChatGPT token" };
      }
    },
    {
      body: t.Object({
        accessToken: t.String(),
      }),
    },
  );
