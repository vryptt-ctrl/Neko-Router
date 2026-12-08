// Centralized, typed environment configuration.
//
// Bun loads `.env` automatically before the app starts, so every value here is
// read once at import time. `src/index.ts` restarts the process when `.env`
// changes, which keeps this snapshot accurate.

function readString(name: string, fallback = ""): string {
  const value = process.env[name];
  return value === undefined ? fallback : value.trim();
}

function readInt(
  name: string,
  fallback: number,
  bounds: { min?: number; max?: number } = {},
): number {
  const raw = readString(name);
  if (raw === "") return fallback;

  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) {
    console.warn(`[Config] Ignoring invalid ${name}="${raw}" (expected an integer).`);
    return fallback;
  }

  const min = bounds.min ?? Number.MIN_SAFE_INTEGER;
  const max = bounds.max ?? Number.MAX_SAFE_INTEGER;
  return Math.min(max, Math.max(min, parsed));
}

function readBoolean(name: string, fallback = false): boolean {
  const raw = readString(name).toLowerCase();
  if (raw === "") return fallback;
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

function readList(name: string): string[] {
  return readString(name)
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

const nodeEnv = readString("NODE_ENV", "development");
const telemetryRetentionRaw = readString("TELEMETRY_RETENTION_HOURS");

function resolveTelemetryRetentionHours(): number {
  // Default 24h; 0 explicitly disables pruning (keep full log history).
  if (telemetryRetentionRaw === "") return 24;
  const hours = Number(telemetryRetentionRaw);
  if (!Number.isFinite(hours)) return 24;
  return hours > 0 ? hours : 0;
}

export const env = {
  nodeEnv,
  isProduction: nodeEnv === "production",

  port: readInt("PORT", 3000, { min: 0, max: 65535 }),
  host: readString("HOST", "0.0.0.0"),

  dbPath: readString("DB_PATH", "data/router.db"),

  // Optional. When empty or weak, a strong secret is generated and persisted
  // in the settings table (see src/db/index.ts).
  jwtSecret: readString("JWT_SECRET"),

  // Empty means "same-origin only". Wildcards are dropped because credentialed
  // CORS must never be combined with "*".
  corsOrigins: readList("CORS_ORIGINS").filter((origin) => origin !== "*"),

  // Optional token required by the first-owner setup endpoint.
  setupToken: readString("SETUP_TOKEN"),

  telemetryRetentionHours: resolveTelemetryRetentionHours(),

  turnstileSiteKey: readString("TURNSTILE_SITE_KEY"),
  turnstileSecretKey: readString("TURNSTILE_SECRET_KEY"),

  antigravityClientId: readString("ANTIGRAVITY_CLIENT_ID"),
  antigravityClientSecret: readString("ANTIGRAVITY_CLIENT_SECRET"),

  toolsAllowPrivateHosts: readBoolean("TOOLS_ALLOW_PRIVATE_HOSTS", false),
} as const;
