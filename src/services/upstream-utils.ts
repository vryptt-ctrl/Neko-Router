import { ANTIGRAVITY_CONFIG } from "./antigravity";
import { GITHUB_COPILOT_CONFIG } from "./copilot";

const adjectives = [
  "hyper",
  "quantum",
  "stellar",
  "apex",
  "swift",
  "cyber",
  "turbo",
  "neon",
  "vivid",
  "sonic",
  "ultra",
  "prime",
  "shadow",
  "cosmic",
  "emerald",
];

const nouns = [
  "falcon",
  "lynx",
  "neko",
  "panther",
  "router",
  "gateway",
  "pulse",
  "engine",
  "spark",
  "node",
  "core",
  "vertex",
  "nexus",
  "orbit",
];

export function generateRandomAlias(): string {
  const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
  const noun = nouns[Math.floor(Math.random() * nouns.length)];
  const num = Math.floor(10 + Math.random() * 90);
  return `${adj}-${noun}-${num}`;
}

export function maskKey(key: string): string {
  if (!key) return "******";
  const trimmed = key.trim();
  if (trimmed.length <= 8) return "******";
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

export function parseRawKeysInput(
  rawKeys: string,
  defaultPrefix = "API Key",
  startIndex = 1,
): Array<{ name: string; key: string }> {
  if (!rawKeys || !rawKeys.trim()) return [];

  const lines = rawKeys.split(/\r?\n/);
  const results: Array<{ name: string; key: string }> = [];
  let counter = startIndex;

  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;

    // Check if comma-separated on a single line (unless the line has label: key format)
    if (trimmedLine.includes(",") && !trimmedLine.includes(":")) {
      const parts = trimmedLine
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      for (const part of parts) {
        const cleanKey = part.replace(/^["']|["']$/g, "").trim();
        if (cleanKey.length > 0) {
          results.push({
            name: `${defaultPrefix} #${counter++}`,
            key: cleanKey,
          });
        }
      }
      continue;
    }

    // Check if line has label: key or label = key
    const match = trimmedLine.match(/^([^:=]+)[:=]\s*(.+)$/);
    if (match) {
      const label = match[1]!.trim();
      const rawKey = match[2]!.trim().replace(/^[,"';]+|[,"';]+$/g, "");
      if (rawKey.length > 0) {
        results.push({
          name: label || `${defaultPrefix} #${counter++}`,
          key: rawKey,
        });
        continue;
      }
    }

    // Single key on line
    const cleanKey = trimmedLine.replace(/^[,"';]+|[,"';]+$/g, "");
    if (cleanKey.length > 0) {
      results.push({
        name: `${defaultPrefix} #${counter++}`,
        key: cleanKey,
      });
    }
  }

  return results;
}

export async function testSingleKey(
  provider: "openai" | "anthropic",
  baseUrl: string | null,
  key: string,
): Promise<{ success: boolean; latencyMs: number; error?: string; message?: string }> {
  const startTime = performance.now();
  const effectiveBaseUrl =
    baseUrl && baseUrl.trim().length > 0
      ? baseUrl.replace(/\/+$/, "")
      : provider === "openai"
        ? "https://api.openai.com/v1"
        : "https://api.anthropic.com";

  // Check if token is a GitHub Copilot token (starts with ghu_ or gho_)
  const isCopilot =
    key.startsWith("ghu_") ||
    key.startsWith("gho_") ||
    effectiveBaseUrl.includes("githubcopilot.com");
  if (isCopilot) {
    if (key.startsWith("ghu_") || key.startsWith("gho_")) {
      try {
        const res = await fetch(GITHUB_COPILOT_CONFIG.COPILOT_TOKEN_URL, {
          headers: {
            Authorization: `token ${key}`,
            "User-Agent": GITHUB_COPILOT_CONFIG.USER_AGENT,
            "Editor-Version": `vscode/${GITHUB_COPILOT_CONFIG.VSCODE_VERSION}`,
            "Editor-Plugin-Version": `copilot-chat/${GITHUB_COPILOT_CONFIG.COPILOT_CHAT_VERSION}`,
            "x-github-api-version": GITHUB_COPILOT_CONFIG.API_VERSION,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(10000),
        });
        const latencyMs = Math.round(performance.now() - startTime);
        if (res.ok) {
          const data = (await res.json()) as any;
          const expDate = data?.expires_at
            ? new Date(data.expires_at * 1000).toLocaleTimeString()
            : "";
          return {
            success: true,
            latencyMs,
            message: `GitHub Copilot token is active and valid!${expDate ? ` (Session refreshed: ${expDate})` : ""}`,
          };
        } else {
          return {
            success: false,
            latencyMs,
            error:
              res.status === 401 || res.status === 403
                ? "This GitHub account does not have an active GitHub Copilot subscription."
                : `HTTP ${res.status}: Failed to verify GitHub Copilot token`,
          };
        }
      } catch (e: any) {
        const latencyMs = Math.round(performance.now() - startTime);
        return { success: false, latencyMs, error: e?.message || "Connection to GitHub timed out" };
      }
    }
  }

  // Check if token is Antigravity (Google OAuth)
  const isAntigravity =
    key.startsWith("ya29.") ||
    effectiveBaseUrl.includes("cloudcode-pa.googleapis.com") ||
    effectiveBaseUrl.includes("daily-cloudcode-pa.googleapis.com");
  if (isAntigravity) {
    try {
      const res = await fetch(`${ANTIGRAVITY_CONFIG.USER_INFO_URL}?alt=json`, {
        headers: {
          Authorization: `Bearer ${key}`,
          "x-request-source": "local",
        },
        signal: AbortSignal.timeout(10000),
      });
      const latencyMs = Math.round(performance.now() - startTime);
      if (res.ok) {
        const userInfo = (await res.json()) as any;
        return {
          success: true,
          latencyMs,
          message: `Antigravity Google account active! (${userInfo.email || userInfo.name || "Authenticated"})`,
        };
      } else {
        return {
          success: false,
          latencyMs,
          error: `HTTP ${res.status}: Failed to verify Google OAuth token (expired or invalid)`,
        };
      }
    } catch (e: any) {
      const latencyMs = Math.round(performance.now() - startTime);
      return {
        success: false,
        latencyMs,
        error: e?.message || "Connection to Google OAuth timed out",
      };
    }
  }

  try {
    if (provider === "openai") {
      const url = `${effectiveBaseUrl}/models`;
      const headers: Record<string, string> = {
        Authorization: `Bearer ${key}`,
      };

      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(10000),
      });
      const latencyMs = Math.round(performance.now() - startTime);
      if (res.ok) {
        return { success: true, latencyMs, message: "Connection successful" };
      } else {
        const text = await res.text();
        return {
          success: false,
          latencyMs,
          error: `HTTP ${res.status}: ${text.slice(0, 200)}`,
        };
      }
    } else {
      const url = `${effectiveBaseUrl}/v1/messages`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: "claude-3-haiku-20240307",
          max_tokens: 1,
          messages: [{ role: "user", content: "hi" }],
        }),
        signal: AbortSignal.timeout(10000),
      });
      const latencyMs = Math.round(performance.now() - startTime);
      if (res.ok || res.status === 400) {
        return { success: true, latencyMs, message: "Connection successful" };
      } else {
        const text = await res.text();
        return {
          success: false,
          latencyMs,
          error: `HTTP ${res.status}: ${text.slice(0, 200)}`,
        };
      }
    }
  } catch (e: any) {
    const latencyMs = Math.round(performance.now() - startTime);
    return { success: false, latencyMs, error: e?.message || "Connection timeout or failed" };
  }
}
