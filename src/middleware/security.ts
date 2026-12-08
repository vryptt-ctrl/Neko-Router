import { Elysia } from "elysia";

/**
 * Global security headers. Swagger UI relies on inline scripts/styles, so the
 * strict CSP is skipped there. HSTS is only sent on HTTPS requests (directly or
 * via a reverse proxy advertising X-Forwarded-Proto).
 */
export const securityHeaders = new Elysia({ name: "security-headers" }).onAfterHandle(
  { as: "global" },
  ({ request, set }) => {
    const path = new URL(request.url).pathname;
    set.headers["X-Content-Type-Options"] = "nosniff";
    set.headers["Referrer-Policy"] = "no-referrer";
    set.headers["X-Frame-Options"] = "DENY";
    set.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";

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
  },
);
