import { existsSync, watch } from "node:fs";
import { join } from "node:path";
import { cors } from "@elysiajs/cors";
import { swagger } from "@elysiajs/swagger";
import { Elysia } from "elysia";
import { env } from "./config/env";
import { initDatabase } from "./db";
import { securityHeaders } from "./middleware/security";
import { adminRoutes } from "./routes/admin";
import { routerApiKeysRoutes } from "./routes/api-keys";
import { apiProvidersRoutes } from "./routes/api-providers";
import { authRoutes } from "./routes/auth";
import { invitesRoutes } from "./routes/invites";
import { keysRoutes } from "./routes/keys";
import { mcpRoutes } from "./routes/mcp";
import { modelAliasesRoutes } from "./routes/model-aliases";
import { modelsRoutes } from "./routes/models";
import { playgroundRoutes } from "./routes/playground";
import { proxyRoutes } from "./routes/proxy";
import { telemetryRoutes } from "./routes/telemetry";
import { toolsRoutes } from "./routes/tools";
import { upstreamRoutes } from "./routes/upstreams";
import { usersRoutes } from "./routes/users";
import { pruneResponseCache } from "./services/optimizer";
import {
  backfillUsageStats,
  getTelemetryRetentionHours,
  pruneTelemetryLogs,
  pruneToolLogs,
} from "./services/telemetry";
import { bundleFrontend, htmlTemplate, webHandler } from "./web/handler";

// Initialize database schema and run legacy cleanups
await initDatabase();

// Capture lifetime usage aggregates from existing telemetry BEFORE retention
// prunes the raw logs. Dashboard "All Time" reads these aggregates, so token
// totals persist even though telemetry logs are auto-pruned.
backfillUsageStats();

// Telemetry log auto-pruning (default 24h). Set TELEMETRY_RETENTION_HOURS=0
// to keep raw logs forever.
const telemetryRetentionHours = getTelemetryRetentionHours();

// Housekeeping: telemetry + tool logs follow the retention setting; the exact
// response cache always drops expired rows so it cannot grow without bound.
const runHousekeeping = () => {
  if (telemetryRetentionHours > 0) {
    pruneTelemetryLogs(telemetryRetentionHours);
    pruneToolLogs(telemetryRetentionHours);
  }
  pruneResponseCache();
};

try {
  runHousekeeping();
  setInterval(runHousekeeping, 60 * 60 * 1000);
} catch (e) {
  console.error("[Telemetry] Failed to schedule housekeeping:", e);
}
if (telemetryRetentionHours <= 0) {
  console.log("[Telemetry] Auto-pruning disabled — keeping full request history.");
}

// Pre-bundle frontend in memory on startup (background)
bundleFrontend().catch((err) => console.error("[Frontend] Bundle preheat error:", err));

// Watch .env for changes in both development and production
const envPath = join(process.cwd(), ".env");
if (existsSync(envPath)) {
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  watch(envPath, (eventType) => {
    if (eventType === "change" || eventType === "rename") {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        console.log(
          "\x1b[33m%s\x1b[0m",
          "⚙️  [.env] Configuration change detected! Reloading process...",
        );
        process.exit(0);
      }, 300);
    }
  });
}

const port = env.port;
const host = env.host;

// Same-origin by default. Set CORS_ORIGINS (comma-separated) only when the
// dashboard is served from a different origin. Wildcards are intentionally
// ignored because credentials are enabled.
const corsOrigins = env.corsOrigins;

const app = new Elysia()
  .use(
    cors({
      origin: corsOrigins.length > 0 ? corsOrigins : false,
      credentials: true,
      allowedHeaders: [
        "Content-Type",
        "Authorization",
        "x-api-key",
        "anthropic-version",
        "anthropic-beta",
      ],
    }),
  )
  .use(
    swagger({
      path: "/swagger",
      documentation: {
        info: {
          title: "Neko-Router API Gateway",
          version: "1.0.0",
          description:
            "Ultra-low latency AI Gateway & Router for OpenAI and Anthropic compatible endpoints with real-time stream passthrough and token telemetry.",
        },
        tags: [
          { name: "Proxy", description: "AI proxy endpoints (OpenAI & Anthropic)" },
          { name: "Tools", description: "Web search and URL fetch utilities" },
          { name: "Auth", description: "Multi-user authentication, setup & registration" },
          { name: "Users", description: "User accounts and roles management" },
          { name: "Invites", description: "Invite code generation and revocation" },
          {
            name: "Playground",
            description: "Dashboard chat testing for OpenAI & Anthropic formats",
          },
          { name: "Keys", description: "Client access keys management" },
          { name: "Router Keys", description: "Router integration API keys management" },
          { name: "Upstreams", description: "Upstream provider keys management" },
          {
            name: "API Providers",
            description: "BandelBanget and external API providers management",
          },
          { name: "Models", description: "Router model catalog, key access and usage statistics" },
          { name: "Telemetry", description: "Token usage and latency metrics" },
          { name: "Admin", description: "Database backup, restore, and system metrics" },
        ],
      },
    }),
  )
  .use(securityHeaders)
  // Health & Info Endpoint
  .get("/health", () => ({ status: "ok", timestamp: Date.now() }))
  // Register Route Modules
  .use(authRoutes)
  .use(usersRoutes)
  .use(invitesRoutes)
  .use(playgroundRoutes)
  .use(keysRoutes)
  .use(routerApiKeysRoutes)
  .use(upstreamRoutes)
  .use(apiProvidersRoutes)
  .use(modelsRoutes)
  .use(modelAliasesRoutes)
  .use(mcpRoutes)
  .use(telemetryRoutes)
  .use(adminRoutes)
  .use(toolsRoutes)
  .use(proxyRoutes)
  // Dynamic Web Frontend Handler
  .use(webHandler)
  // Catch-all SPA route: serves dynamic HTML template (no dist needed)
  .get("*", ({ set }) => {
    set.headers["Content-Type"] = "text/html; charset=utf-8";
    return htmlTemplate;
  });

app.listen({ port, hostname: host }, () => {
  console.log(`🐱 Neko-Router AI Gateway is running at http://${host}:${port}`);
  console.log(`📖 Interactive OpenAPI Docs at http://${host}:${port}/swagger`);
});

export { app };
export type App = typeof app;
