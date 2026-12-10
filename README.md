<p align="center">
<img src="src/web/public/android-chrome-192x192.png" alt="Neko-Router" width="128" height="128" />
</p>

<h1 align="center">Neko-Router</h1>

High-performance, ultra-low overhead headless AI Gateway & Router designed for OpenAI and Anthropic compatible endpoints, built with **Bun**, **ElysiaJS**, native `bun:sqlite` with **Drizzle ORM** (WAL mode), with native **Elysia Eden** type-safe RPC client support. The backend is being migrated to Rust (`backend/`, actix-web + sqlx) while the Bun implementation keeps running as the reference during the parallel run.

---

## Features

- **Ultra-Low Latency & Instant TTFT**: Zero-overhead WebStream passthrough for streaming responses (`text/event-stream`), piping chunks directly to clients without buffering delays.
- **Real-Time Token Telemetry & Cache Tracking**: Automatically extracts prompt tokens, completion tokens, and **cached tokens** from regular JSON responses and streaming SSE chunks (OpenAI `prompt_tokens_details.cached_tokens` and Anthropic `cache_read_input_tokens`).
- **Global Prompt & Token Optimizers**:
  - **Exact Response Cache Engine**: Caches exact prompt completions in SQLite for instant 0ms TTFT responses (`X-Cache-Status: HIT`) with configurable TTL and purge capabilities.
  - **RTK (Repeated Token Knowledge) Compression**: Prunes duplicate consecutive lines, redundant sentences, and repetitive chat history bloat before forwarding upstream.
  - **Caveman Mode**: Injects ultra-dense conciseness directives to strip conversational fluff, preambles, greetings, and apologies, slashing completion tokens.
  - **Whitespace & Prompt Minifier**: Normalizes excessive line breaks and trailing whitespace before tokenizer processing.
- **Client Key Management & Token Quota Limiting**: Generate client access keys with standard `sk-neko-...` prefix, protected by both a requests-per-minute rate limiter and a total cumulative **Token Quota Limiter** (HTTP 429 `insufficient_quota` on exhaustion).
- **Built-in Playground**: Chat-test any routed model from the dashboard using OpenAI Chat or Anthropic Messages format, with streaming, per-response latency, TTFT, token, TPS and cost metrics. Client keys stay server-side.
- **Upstream Providers, Multi-Key Pools & Model Routing**: Configure OpenAI and Anthropic providers with multi-key pools for automatic key rotation and load balancing, custom base URLs (e.g. Ollama, vLLM, OpenRouter), priority weights, request timeouts, and live connection testing.
- **Elysia Eden Ready**: Directly export `App` type (`export type App = typeof app`) for 100% end-to-end type-safe consumption in any frontend or service using `@elysiajs/eden`.
- **Multi-User Auth with Invite Codes**: Owner-created invite codes let team members register with a username and password. Roles (`owner`, `admin`) gate access, sessions are signed HTTP-only JWT cookies, and passwords are hashed with `Bun.password` (bcrypt).
- **SQLite Database Management**: Export checkpointed `.sqlite` backups; import databases with automatic SQLite magic header and schema integrity checks.
- **HTTPS-Only API Enforcement**: Optional global switch in Settings to reject unencrypted HTTP requests to AI proxy endpoints, enforcing TLS encryption and inspecting `X-Forwarded-Proto` reverse proxy headers.
- **Interactive API Documentation**: Built-in Swagger/OpenAPI UI available at `/swagger` and complete integration docs in `API_Docs.md`.
- **Docker Deployment**: Multi-stage Rust backend build with a slim Debian runtime and a `./data` volume for the SQLite database.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the module layout, request lifecycle, and engineering conventions.

---

## Project Structure

```text
Neko-Router/
├── src/                        # Headless Backend (Bun + ElysiaJS)
│   ├── config/env.ts           # Typed environment configuration
│   ├── lib/
│   │   ├── http.ts             # Credential extraction & error envelopes
│   │   ├── sse.ts              # Incremental SSE line reader
│   │   └── logger.ts           # Leveled logger
│   ├── db/
│   │   ├── index.ts            # SQLite connection, WAL pragma, table init
│   │   └── schema.ts           # Drizzle ORM schema definitions
│   ├── middleware/
│   │   ├── auth.ts             # Cookie, Bearer JWT, and client key auth guard
│   │   └── security.ts         # Security headers (CSP, HSTS, ...)
│   ├── routes/                 # Elysia route modules (auth, keys, upstreams, proxy, ...)
│   ├── services/
│   │   ├── compat/             # Anthropic <-> OpenAI translation layer
│   │   ├── failover.ts         # Upstream retry policy & key ordering
│   │   ├── model-catalog.ts    # Model listing, status & capabilities
│   │   └── ...                 # router, proxy, telemetry, optimizer, tools, auth
│   └── index.ts                # Bootstrap: config, DB, routes, listen
├── backend/                    # Rust backend (migration target)
│   ├── Cargo.toml              # One crate: library + thin binary
│   ├── DESIGN.md               # Architecture & migration decisions
│   ├── src/
│   │   ├── main.rs             # Bootstrap: env, DB, housekeeping, server, shutdown
│   │   ├── config.rs           # Typed environment configuration
│   │   ├── db/                 # Pools, migrations, models, repositories
│   │   ├── routes/             # /api/* and /v1/* handlers
│   │   ├── services/           # proxy, routing, optimizer, telemetry, compat
│   │   └── web/                # Static dashboard serving + SPA fallback
│   └── tests/                  # Integration tests (actix_web::test)
├── tests/                      # Unit test suites (bun test)
├── data/                       # Local SQLite storage folder
│   └── router.db               # Persisted SQLite database (WAL mode)
├── API_Docs.md                # Complete API integration manual
├── Dockerfile                  # Lightweight Bun alpine Dockerfile
├── docker-compose.yml          # Host network docker compose with volume mapping
├── biome.json                  # Formatter & linter configuration
├── bunfig.toml                 # Bun runtime/test configuration
├── .env.example                # Example environment variables
└── package.json
```

---

## Quick Start

### Prerequisites
- [Bun](https://bun.sh) (v1.1+) installed locally, OR Docker & Docker Compose.
- [Rust](https://rustup.rs) stable (only needed to run the `backend/` rewrite).

### 1. Local Development

```bash
# Clone the repository
git clone https://github.com/your-username/Neko-Router.git
cd Neko-Router

# Install backend dependencies
bun install

# Copy environment file
cp .env.example .env

# Start development server with live reload
bun run dev
```

Server endpoints:
- **API Root**: [http://localhost:3000](http://localhost:3000)
- **Interactive Swagger OpenAPI Docs**: [http://localhost:3000/swagger](http://localhost:3000/swagger)
- **Health Check**: [http://localhost:3000/health](http://localhost:3000/health)

### 2. Rust backend (migration target)

The Rust backend lives in `backend/` and is a drop-in replacement for the Bun
server (same schema, endpoints, cookies and error envelopes). It needs a Rust
stable toolchain (see `backend/rust-toolchain.toml`).

```bash
cp .env.example .env
cd backend

# During the migration both backends run side by side, each against its own
# copy of the SQLite file (never two writers on the same file).
DB_PATH=../data/router-rust.db PORT=3200 cargo run

# Meanwhile the Bun reference backend keeps serving the dashboard on :3000:
cd .. && bun run dev
```

The dashboard is served by the Rust backend from `src/web/dist` when that
folder exists (built separately, see `backend/src/web`). The `.env` file is
watched: any change triggers a graceful shutdown after 300 ms; run the process
under a supervisor (or `bun scripts/dev.ts`-style reload) to restart it.

#### Rust tooling commands

| Command (in `backend/`) | Purpose |
|---|---|
| `cargo run` | Start the Rust backend |
| `cargo check --all-targets` | Fast type check including tests |
| `cargo test` | Unit + integration tests |
| `cargo fmt` / `cargo fmt --check` | Apply / verify `rustfmt` |
| `cargo clippy -- -D warnings` | Lints, warnings are errors |
| `cargo build --release` | Production binary |

CI for the Rust backend runs `cargo fmt --check`, `cargo clippy -- -D warnings`
and `cargo test` (`.github/workflows/rust.yml`).

### Quality & tooling scripts

| Command | Purpose |
|---|---|
| `bun run typecheck` | TypeScript check (`tsc --noEmit`) |
| `bun test` | Unit tests (`bun test`) |
| `bun run lint` | Biome lint + format check |
| `bun run format` | Apply Biome formatting |
| `bun run css:build` | Rebuild `src/web/compiled.css` from `src/web/index.css` |
| `bun run css:watch` | Same, in watch mode |

### Security-related environment variables
- `JWT_SECRET` — optional. Leave blank to auto-generate a strong secret persisted in the database. Weak/known placeholders are ignored.
- `CORS_ORIGINS` — comma-separated allowlist of browser origins. Empty means same-origin only (recommended).
- `SETUP_TOKEN` — optional token required by the first-owner setup endpoint. Recommended when the instance is reachable from the network before setup.

---

## Docker Deployment

The `Dockerfile` is a multi-stage build: a `rust:1-bookworm` builder compiles
the Rust backend (`backend/`), and a slim `debian:bookworm-slim` runtime ships
only the binary. The dashboard is built separately into `src/web/dist` (it is
copied into the image when present); without it the container serves the API
only.

```bash
# 1. Prepare environment
cp .env.example .env

# 2. Start container with volume mapping
docker compose up -d --build
```

`docker-compose.yml` bind-mounts `./data` to `/app/data`, so the SQLite
database (`DB_PATH=data/router.db`) survives container rebuilds.

---

## Frontend Integration with Elysia Eden

Any frontend framework (React, Next.js, Vue, Svelte, Astro, etc.) or Node/Bun client can connect to Neko-Router with 100% end-to-end type safety using `@elysiajs/eden`:

```bash
bun add @elysiajs/eden
```

```ts
import { treaty } from "@elysiajs/eden";
import type { App } from "./src/index"; // or shared App type

// Initialize type-safe client
export const client = treaty<App>("localhost:3000");

// Check health
const { data: health } = await client.health.get();
console.log(health); // { status: "ok", timestamp: ... }

// Fetch client keys with full autocomplete & TypeScript validation
const { data: keys, error } = await client.api.keys.get({
  headers: {
    authorization: "Bearer your-session-or-api-key",
  },
});
```

---

## API Usage Examples

### 1. OpenAI SDK (Python)

```python
from openai import OpenAI

client = OpenAI(
    api_key="sk-neko-your-client-key",
    base_url="http://localhost:3000/v1"
)

response = client.chat.completions.create(
    model="gpt-4o",
    messages=[{"role": "user", "content": "Explain quantum computing briefly."}],
    stream=True
)

for chunk in response:
    print(chunk.choices[0].delta.content or "", end="")
```

### 2. Anthropic Claude SDK (TypeScript / Node)

```typescript
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({
  apiKey: "sk-neko-your-client-key",
  baseURL: "http://localhost:3000",
});

const response = await client.messages.create({
  model: "claude-3-5-sonnet-20241022",
  max_tokens: 1024,
  messages: [{ role: "user", content: "Hello Claude via Neko-Router!" }],
  stream: true,
});

for await (const event of response) {
  if (event.type === "content_block_delta") {
    process.stdout.write(event.delta?.text || "");
  }
}
```

### 3. cURL Stream Passthrough

```bash
curl -N http://localhost:3000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer sk-neko-your-client-key" \
  -d '{
    "model": "gpt-4o",
    "stream": true,
    "messages": [{"role": "user", "content": "Tell me a short joke."}]
  }'
```

---

## Endpoints Summary

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| `GET` | `/health` | Healthcheck & system status | No |
| `GET` | `/swagger` | Interactive Swagger API docs | No |
| `GET` | `/api/auth/status` | Check setup requirement & session status | No |
| `POST` | `/api/auth/setup` | Create the first owner account | No (only when empty) |
| `POST` | `/api/auth/register` | Register with an invite code | Invite code |
| `POST` | `/api/auth/login` | Login with username & password | No |
| `POST` | `/api/auth/change-password` | Change your own password | Session |
| `POST` | `/api/auth/logout-all` | Invalidate every session for your account | Session |
| `GET` | `/api/users` | List dashboard users | Owner session |
| `GET` | `/api/invites` | List invite codes | Owner session |
| `GET` | `/api/playground/bootstrap` | List sanitized client keys for Playground | Session |
| `POST` | `/api/playground/chat` | Playground chat (OpenAI format, streaming supported) | Session |
| `POST` | `/api/playground/messages` | Playground chat (Anthropic Messages format) | Session |
| `GET` | `/api/model-aliases` | List public model aliases | Session / Key |
| `POST` | `/api/model-aliases` | Create or update a model alias | Session / Key |
| `PATCH` | `/api/model-aliases/:alias` | Update a model alias | Session / Key |
| `DELETE` | `/api/model-aliases/:alias` | Delete a model alias | Session / Key |
| `POST` | `/mcp` | MCP server (JSON-RPC: initialize, ping, tools/list, tools/call) | Session / Key |
| `GET` | `/api/keys` | List client access keys & token quotas | Session / Key |
| `POST` | `/api/keys` | Generate new client access key (`sk-neko-...`) | Session / Key |
| `GET` | `/api/upstreams` | List configured upstream provider keys | Session / Key |
| `POST` | `/api/upstreams` | Add upstream key (OpenAI/Anthropic) | Session / Key |
| `POST` | `/api/upstreams/:id/test` | Ping upstream key & measure latency | Session / Key |
| `GET` | `/api/telemetry/stats` | Aggregated usage, cached tokens & latency metrics | Session / Key |
| `GET` | `/api/telemetry/logs` | Real-time paginated request telemetry logs | Session / Key |
| `GET` | `/api/telemetry/tool-logs` | Latest search & fetch tool logs | Session / Key |
| `GET` | `/api/admin/settings/optimizations` | Read global prompt & token optimizer flags | Session / Key |
| `POST` | `/api/admin/settings/optimizations` | Update global prompt & token optimizer flags | Session / Key |
| `POST` | `/api/admin/cache/clear` | Purge exact response cache table | Session / Key |
| `GET` | `/api/admin/db/export` | Download SQLite backup file | Session / Key |
| `POST` | `/api/admin/db/import` | Upload & verify SQLite database | Session / Key |
| `GET` | `/api/admin/system` | Runtime diagnostics & memory usage | Session / Key |
| `POST` | `/v1/chat/completions` | OpenAI Chat Completions proxy | Client Key (`sk-neko-...`) |
| `GET` | `/v1/models` | List available models | Client Key (`sk-neko-...`) |
| `POST` | `/v1/messages` | Anthropic Claude Messages proxy | Client Key (`sk-neko-...`) |
| `POST` | `/v1/tools/search` | Multi-engine web search (`title`, `url`, `snippet`) | Client Key (`sk-neko-...`) |
| `POST` | `/v1/tools/fetch` | Fetch a URL and extract readable text | Client Key (`sk-neko-...`) |
