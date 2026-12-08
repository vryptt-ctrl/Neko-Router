import { cors } from "@elysiajs/cors";
import { swagger } from "@elysiajs/swagger";
import { Elysia } from "elysia";
import { existsSync, watch } from "node:fs";
import { join } from "node:path";
import { initDatabase } from "./db";
import { adminRoutes } from "./routes/admin";
import { routerApiKeysRoutes } from "./routes/api-keys";
import { apiProvidersRoutes } from "./routes/api-providers";
import { authRoutes } from "./routes/auth";
import { invitesRoutes } from "./routes/invites";
import { keysRoutes } from "./routes/keys";
import { modelsRoutes } from "./routes/models";
import { playgroundRoutes } from "./routes/playground";
import { proxyRoutes } from "./routes/proxy";
import { telemetryRoutes } from "./routes/telemetry";
import { toolsRoutes } from "./routes/tools";
import { upstreamRoutes } from "./routes/upstreams";
import { usersRoutes } from "./routes/users";
import {
  backfillUsageStats,
  getTelemetryRetentionHours,
  pruneTelemetryLogs,
} from "./services/telemetry";
import { bundleFrontend, htmlTemplate, webHandler } from "./web/handler";

// Initialize database schema and default PIN
await initDatabase();

// Capture lifetime usage aggregates from existing telemetry BEFORE retention
// prunes the raw logs. Dashboard "All Time" reads these aggregates, so token
// totals persist even though telemetry logs are auto-pruned.
backfillUsageStats();

// Telemetry log auto-pruning (default 24h). Set TELEMETRY_RETENTION_HOURS=0
// to keep raw logs forever.
const telemetryRetentionHours = getTelemetryRetentionHours();
if (telemetryRetentionHours > 0) {
  try {
    pruneTelemetryLogs(telemetryRetentionHours);
    setInterval(
      () => {
        pruneTelemetryLogs(telemetryRetentionHours);
      },
      60 * 60 * 1000,
    );
  } catch (e) {
    console.error("[Telemetry] Failed to schedule telemetry pruning:", e);
  }
} else {
  console.log("[Telemetry] Auto-pruning disabled — keeping full request history.");
}

// Pre-bundle frontend in memory on startup (background)
bundleFrontend().catch((err) => console.error("[Frontend] Bundle preheat error:", err));

// Watch .env for changes in both development and production
const envPath = join(process.cwd(), ".env");
if (existsSync(envPath)) {
  let debounceTimer: any = null;
  watch(envPath, (eventType) => {
    if (eventType === "change" || eventType === "rename") {
      clearTimeout(debounceTimer);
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

const port = parseInt(process.env.PORT || "3000", 10);
const host = process.env.HOST || "0.0.0.0";

// Same-origin by default. Set CORS_ORIGINS (comma-separated) only when the
// dashboard is served from a different origin. Wildcards are intentionally
// ignored because credentials are enabled.
const corsOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin && origin !== "*");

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
  .onAfterHandle(({ request, set }) => {
    const path = new URL(request.url).pathname;
    set.headers["X-Content-Type-Options"] = "nosniff";
    set.headers["Referrer-Policy"] = "no-referrer";
    set.headers["X-Frame-Options"] = "DENY";
    set.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";

    // Swagger UI relies on inline scripts/styles, so keep CSP off that page.
    if (path !== "/swagger" && !path.startsWith("/swagger/")) {
      set.headers["Content-Security-Policy"] =
        "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
    }

    const proto = request.headers.get("x-forwarded-proto");
    const isHttps =
      proto?.split(",")[0]?.trim() === "https" || new URL(request.url).protocol === "https:";
    if (isHttps) {
      set.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
    }
  })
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
