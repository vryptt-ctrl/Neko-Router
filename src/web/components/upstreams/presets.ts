export interface FormKeyEntry {
  id: string;
  name: string;
  key: string;
  isActive: boolean;
  showSecret?: boolean;
  testing?: boolean;
  testResult?: { success: boolean; latencyMs?: number; error?: string } | null;
  jwtInfo?: { email?: string; exp?: number; isExpired?: boolean } | null;
  refreshToken?: string;
  expiresAt?: number;
}

export interface ProviderPreset {
  id: string;
  name: string;
  provider: "openai" | "anthropic";
  baseUrl: string;
  iconBg: string;
  category: "oauth" | "account" | "api_key" | "free_tier" | "api_provider";
  authType?: "oauth" | "account" | "api_key";
  domainMatch?: string;
  badge?: string;
  description?: string;
}

export function parseJwtInfo(
  token: string,
): { email?: string; exp?: number; isExpired?: boolean } | null {
  try {
    const parts = token.trim().split(".");
    const payloadPart = parts[1];
    if (parts.length === 3 && payloadPart) {
      const payloadStr = atob(payloadPart.replace(/-/g, "+").replace(/_/g, "/"));
      const payload = JSON.parse(payloadStr);
      const email =
        payload?.email || payload?.["https://api.openai.com/profile"]?.email || payload?.sub;
      const exp = typeof payload?.exp === "number" ? payload.exp : undefined;
      const isExpired = exp ? Date.now() >= exp * 1000 : false;
      return { email, exp, isExpired };
    }
  } catch (_e) {}
  return null;
}

export const PRESET_PROVIDERS: ProviderPreset[] = [
  // OAuth Provider: Antigravity
  {
    id: "antigravity",
    name: "Antigravity",
    provider: "openai",
    baseUrl: "https://daily-cloudcode-pa.googleapis.com",
    iconBg: "bg-surface-2 border border-line text-fg",
    category: "oauth",
    authType: "oauth",
    badge: "Google OAuth",
    description:
      "Connect via Google Account OAuth (Antigravity Cloud Code). Store multiple Google accounts with automatic Round-Robin load balancing.",
    domainMatch: "cloudcode-pa.googleapis.com",
  },
  // OAuth Provider: GitHub Copilot
  {
    id: "github-copilot",
    name: "GitHub Copilot",
    provider: "openai",
    baseUrl: "https://api.githubcopilot.com",
    iconBg: "bg-surface-2 border border-line text-fg",
    category: "oauth",
    authType: "oauth",
    badge: "OAuth Device Flow",
    description:
      "Connect via GitHub (OAuth Device Code). Store multiple GitHub Copilot accounts with automatic Round-Robin load balancing.",
    domainMatch: "githubcopilot.com",
  },
  // OAuth Provider: OpenAI Codex
  {
    id: "openai-codex",
    name: "OpenAI Codex",
    provider: "openai",
    baseUrl: "https://chatgpt.com/backend-api/codex/responses",
    iconBg: "bg-success-solid border border-success-border text-fg-inverse",
    category: "oauth",
    authType: "oauth",
    badge: "ChatGPT OAuth",
    description:
      "Connect via OpenAI OAuth PKCE Flow (ChatGPT Codex CLI). Store multiple ChatGPT accounts with automatic Round-Robin request routing.",
    domainMatch: "chatgpt.com/backend-api/codex",
  },
  // API Provider Template: BandelBanget (Follow Upstream)
  {
    id: "bandelbanget-follow",
    name: "BandelBanget",
    provider: "openai",
    baseUrl: "https://bandelbanget.xyz/v1",
    iconBg: "bg-brand-subtle border border-brand-500 text-fg",
    category: "api_provider",
    authType: "api_key",
    badge: "Follow Upstream",
    description:
      "Direct pass-through forwarding to BandelBanget. No local secret keys generated in Endpoint & Keys — requests forward with valid BandelBanget credentials and active models sync dynamically.",
  },
  // API Provider Template: BandelBanget (Input Key)
  {
    id: "bandelbanget-input",
    name: "BandelBanget",
    provider: "openai",
    baseUrl: "https://bandelbanget.xyz/v1",
    iconBg: "bg-brand-subtle border border-brand-500 text-fg",
    category: "api_provider",
    authType: "api_key",
    badge: "Input Key",
    description:
      "Standard upstream provider targeting BandelBanget. Add your own personal API keys with automatic round-robin rotation, error fallback failover, and model filtering.",
  },
];
