import os from "node:os";
import { Elysia } from "elysia";
import { anthropicError, openaiError } from "../lib/http";
import { estimateInputTokens } from "../services/anthropic-compat";
import { authenticateClientKey } from "../services/client-auth";
import { getModelStatusResponse, proxyOpenAIModels } from "../services/model-catalog";
import { checkHttpsRequirement } from "../services/optimizer";
import { proxyAnthropicMessages, proxyOpenAIChatCompletions } from "../services/proxy";

const MOTIVATIONAL_QUOTES = [
  { quote: "Talk is cheap. Show me the code.", author: "Linus Torvalds" },
  { quote: "Simplicity is prerequisite for reliability.", author: "Edsger W. Dijkstra" },
  { quote: "Make it work, make it right, make it fast.", author: "Kent Beck" },
  { quote: "First, solve the problem. Then, write the code.", author: "John Johnson" },
  {
    quote: "Bukan karena mudah kita berani, tapi karena kita berani maka semuanya menjadi mungkin.",
    author: "Seneca",
  },
  {
    quote: "Jangan takut melangkah perlahan, takutlah jika hanya berdiam diri.",
    author: "Pepatah",
  },
  {
    quote: "Disiplin dan konsistensi adalah jembatan antara impian dan pencapaian.",
    author: "Jim Rohn",
  },
  {
    quote: "Tetap tenang, berpikir jernih, dan selesaikan tantangan baris demi baris.",
    author: "NekoRouter",
  },
  {
    quote:
      "Any fool can write code that a computer can understand. Good programmers write code that humans can understand.",
    author: "Martin Fowler",
  },
  {
    quote: "Kualitas bukanlah suatu aksi tunggal, melainkan sebuah kebiasaan berkelanjutan.",
    author: "Aristotle",
  },
  { quote: "The only way to do great work is to love what you do.", author: "Steve Jobs" },
  {
    quote: "Bekerjalah dalam hening, biarkan performa dan hasil karyamu yang bersuara.",
    author: "Frank Ocean",
  },
  { quote: "Small daily improvements over time lead to stunning results.", author: "Robin Sharma" },
  { quote: "Focus on being productive instead of busy.", author: "Tim Ferriss" },
  { quote: "Perjalanan seribu mil selalu dimulai dari satu langkah pertama.", author: "Lao Tzu" },
  { quote: "Everything seems impossible until it's done.", author: "Nelson Mandela" },
  { quote: "The best way to predict the future is to invent it.", author: "Alan Kay" },
  { quote: "Code never lies, comments sometimes do.", author: "Ron Jeffries" },
  { quote: "Iterate fast, stay focused, and ship with confidence.", author: "NekoRouter" },
  { quote: "Usaha dan doa tidak pernah mengkhianati hasil.", author: "Anonim" },
  {
    quote:
      "Tantangan adalah apa yang membuat hidup menarik; mengatasinya adalah apa yang membuat hidup bermakna.",
    author: "Joshua J. Marine",
  },
  {
    quote: "Write clean code, build reliable systems, and keep pushing forward.",
    author: "NekoRouter",
  },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const unitIndex = Math.min(Math.max(i, 0), units.length - 1);
  const val = bytes / 1024 ** unitIndex;
  return `${parseFloat(val.toFixed(2))} ${units[unitIndex]}`;
}

function formatUptime(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds <= 0) return "0s";
  const d = Math.floor(totalSeconds / 86400);
  const h = Math.floor((totalSeconds % 86400) / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);

  const parts: string[] = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}m`);
  parts.push(`${s}s`);

  return parts.join(" ");
}

const AVAILABLE_ENDPOINTS = [
  {
    method: "POST",
    path: "/v1/chat/completions",
    auth: "Bearer <client_key> or x-api-key: <client_key>",
    description:
      "OpenAI-compatible Chat Completions API with streaming, prompt caching, failover routing, and token telemetry. Falls back to Anthropic-format upstreams when no OpenAI-compatible provider is available.",
  },
  {
    method: "POST",
    path: "/v1/messages",
    auth: "x-api-key: <client_key> or Bearer <client_key>",
    description:
      "Anthropic-compatible Messages API with full streaming and thinking protocol support. Falls back to OpenAI-compatible upstreams when no Anthropic provider is available.",
  },
  {
    method: "POST",
    path: "/v1/messages/count_tokens",
    auth: "x-api-key: <client_key> or Bearer <client_key>",
    description: "Estimate input tokens for an Anthropic Messages payload (used by Claude Code).",
  },
  {
    method: "GET",
    path: "/v1/models",
    auth: "Public / Optional Client Key",
    description: "List all active AI models across connected upstream providers in OpenAI format.",
  },
  {
    method: "GET",
    path: "/v1/models/status",
    auth: "Public / Optional Client Key",
    description:
      "24-hour model health, latency (ms), and TPS (tokens per second) metrics. Filters to key-accessible models when API key is provided, or all active models publicly.",
  },
  {
    method: "POST",
    path: "/v1/tools/search",
    auth: "Bearer <client_key> or x-api-key: <client_key>",
    description:
      "Search the web with a randomized multi-engine pool (DuckDuckGo, Yahoo) and return { title, url, snippet } results.",
  },
  {
    method: "POST",
    path: "/v1/tools/fetch",
    auth: "Bearer <client_key> or x-api-key: <client_key>",
    description: "Fetch a URL and extract readable text from HTML, JSON, XML, or plain text.",
  },
  {
    method: "GET",
    path: "/models",
    auth: "Public / Optional Client Key",
    description: "Standard OpenAI alias for /v1/models.",
  },
  {
    method: "GET",
    path: "/health",
    auth: "Public",
    description: "Healthcheck probe returning gateway status and timestamp.",
  },
  {
    method: "GET",
    path: "/swagger",
    auth: "Public",
    description: "Interactive OpenAPI / Swagger UI test console and API documentation.",
  },
  {
    method: "GET",
    path: "/v1",
    auth: "Public",
    description:
      "Gateway system diagnostics, hardware specifications, uptime, and endpoint directory.",
  },
];

function getV1Directory() {
  const uptimeSec = Math.floor(process.uptime());
  const mem = process.memoryUsage();
  const cpus = os.cpus();
  const randomMotivation =
    MOTIVATIONAL_QUOTES[Math.floor(Math.random() * MOTIVATIONAL_QUOTES.length)];

  return {
    status: "online",
    gateway: "Neko-Router",
    version: "1.0.0",
    motivation: randomMotivation,
    server: {
      runtime: `Bun v${Bun.version}`,
      platform: `${os.platform()} (${os.arch()})`,
      os: `${os.type()} ${os.release()}`,
      cpus: {
        model: cpus[0]?.model || "Unknown",
        cores: cpus.length,
      },
      memory: {
        rss: formatBytes(mem.rss),
        heap_used: formatBytes(mem.heapUsed),
        heap_total: formatBytes(mem.heapTotal),
        system_total_ram: formatBytes(os.totalmem()),
        system_free_ram: formatBytes(os.freemem()),
      },
      uptime: formatUptime(uptimeSec),
      uptime_seconds: uptimeSec,
      timestamp: new Date().toISOString(),
    },
    endpoints: AVAILABLE_ENDPOINTS,
  };
}

// ---------------------------------------------------------------------------
// Shared handler helpers (all model aliases below reuse these)
// ---------------------------------------------------------------------------

async function readJsonBody(
  request: Request,
  format: "openai" | "anthropic",
): Promise<{ body: any; error: Response | null }> {
  try {
    return { body: await request.json(), error: null };
  } catch {
    return {
      body: null,
      error:
        format === "anthropic"
          ? anthropicError(400, "Malformed JSON payload in request body", "invalid_request_error")
          : openaiError(400, "Malformed JSON payload in request body"),
    };
  }
}

/** Optional client key: invalid keys are rejected, anonymous access is allowed. */
async function authenticateOptional(request: Request) {
  return authenticateClientKey(request, "openai", {
    required: false,
    invalidMessage: "Invalid API key provided",
    invalidParam: null,
  });
}

async function handleModelsList(request: Request) {
  const auth = await authenticateOptional(request);
  if (auth.error) return auth.error;
  return proxyOpenAIModels(auth.clientKey, request.headers);
}

async function handleModelStatus(request: Request, model?: string) {
  const auth = await authenticateOptional(request);
  if (auth.error) return auth.error;
  return getModelStatusResponse(auth.clientKey, request.headers, (model || "").trim());
}

const modelStatusDetail = {
  tags: ["Proxy"],
  summary: "24-hour model health, latency, & TPS stats",
  description:
    "Returns 24-hour health status ('operational', 'degraded', 'offline', 'idle'), average latency (ms), and tokens per second (TPS) for active models. Supports optional client API key for key-scoped models, or public access.",
};

export const proxyRoutes = new Elysia()
  .onBeforeHandle(({ request }) => {
    const httpsErr = checkHttpsRequirement(request);
    if (httpsErr) return httpsErr;
  })
  // Root /v1 Directory & Diagnostics
  .get("/v1", () => getV1Directory(), {
    detail: {
      tags: ["Proxy"],
      summary: "Gateway specifications, uptime & route directory",
      description:
        "Returns server hardware specifications, uptime, dynamic motivation, and available endpoints.",
    },
  })
  .get("/v1/", () => getV1Directory(), {
    detail: {
      tags: ["Proxy"],
      summary: "Gateway specifications, uptime & route directory",
      description:
        "Returns server hardware specifications, uptime, dynamic motivation, and available endpoints.",
    },
  })

  // OpenAI Chat Completions
  .post("/v1/chat/completions", async ({ request }) => {
    const auth = await authenticateClientKey(request, "openai");
    if (auth.error) return auth.error;

    const { body, error } = await readJsonBody(request, "openai");
    if (error) return error;

    return proxyOpenAIChatCompletions(request.headers, body, auth.clientKey!, request.signal);
  })

  // OpenAI Models list (without key: public list; with key: filtered/pass-through)
  .get("/v1/models", ({ request }) => handleModelsList(request))

  // OpenAI Models Status, Latency, & TPS (24h window)
  .get("/v1/models/status", ({ request, query }) => handleModelStatus(request, query?.model), {
    detail: modelStatusDetail,
  })
  .get("/v1/models/info", ({ request, query }) => handleModelStatus(request, query?.model))
  .get("/models/status", ({ request, query }) => handleModelStatus(request, query?.model))
  .get("/models/info", ({ request, query }) => handleModelStatus(request, query?.model))
  .get("/v1/models/:model/status", ({ request, params }) =>
    handleModelStatus(request, params.model),
  )
  .get("/models/:model/status", ({ request, params }) => handleModelStatus(request, params.model))
  .get("/models", ({ request }) => handleModelsList(request))

  // Anthropic Messages
  .post("/v1/messages", async ({ request }) => {
    const auth = await authenticateClientKey(request, "anthropic");
    if (auth.error) return auth.error;

    const { body, error } = await readJsonBody(request, "anthropic");
    if (error) return error;

    return proxyAnthropicMessages(request.headers, body, auth.clientKey!, request.signal);
  })

  // Anthropic token counting (Claude Code compatibility)
  .post("/v1/messages/count_tokens", async ({ request }) => {
    const auth = await authenticateClientKey(request, "anthropic");
    if (auth.error) return auth.error;

    const { body, error } = await readJsonBody(request, "anthropic");
    if (error) return error;

    return { input_tokens: estimateInputTokens(body) };
  });
