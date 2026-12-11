<p align="center">
<img src="web/public/tenrouter.svg" alt="TENRouter" width="128" height="128" />
</p>

<h1 align="center">TENRouter</h1>

High-performance, ultra-low overhead headless AI Gateway & Router for OpenAI- and Anthropic-compatible endpoints, built with **Rust** (`actix-web` + `sqlx`, SQLite WAL) and a **React** dashboard. The former Bun/Elysia backend has been retired in favour of the Rust implementation in [`backend/`](backend/).

---

## Features

- **Ultra-Low Latency & Instant TTFT**: Zero-overhead WebStream passthrough for streaming responses (`text/event-stream`), piping chunks directly to clients without buffering delays.
- **Real-Time Token Telemetry & Cache Tracking**: Automatically extracts prompt tokens, completion tokens, and **cached tokens** from regular JSON responses and streaming SSE chunks (OpenAI `prompt_tokens_details.cached_tokens` and Anthropic `cache_read_input_tokens`).
- **Global Prompt & Token Optimizers**:
  - **Exact Response Cache Engine**: Caches exact prompt completions in SQLite for instant 0ms TTFT responses (`X-Cache-Status: HIT`) with configurable TTL and purge capabilities.
  - **RTK (Repeated Token Knowledge) Compression**: Prunes duplicate consecutive lines, redundant sentences, and repetitive chat history bloat before forwarding upstream.
  - **Caveman Mode**: Injects ultra-dense conciseness directives to strip conversational fluff, preambles, greetings, and apologies, slashing completion tokens.
  - **Whitespace & Prompt Minifier**: Normalizes excessive line breaks and trailing whitespace before tokenizer processing.
- **Client Key Management & Token Quota Limiting**: Generate client access keys with the `sk-neko-...` prefix (retained for compatibility with existing keys), protected by both a requests-per-minute rate limiter and a total cumulative **Token Quota Limiter** (HTTP 429 `insufficient_quota` on exhaustion).
- **Built-in Playground**: Chat-test any routed model from the dashboard using OpenAI Chat or Anthropic Messages format, with streaming, per-response latency, TTFT, token, TPS and cost metrics. Client keys stay server-side.
- **Upstream Providers, Multi-Key Pools & Model Routing**: Configure OpenAI and Anthropic providers with multi-key pools for automatic key rotation and load balancing, custom base URLs (e.g. Ollama, vLLM, OpenRouter), priority weights, request timeouts, and live connection testing.
- **OpenAPI / Swagger**: Self-hosted Swagger UI at `/swagger` with the generated OpenAPI document at `/swagger/openapi.json`.
- **Multi-User Auth with Invite Codes**: Owner-created invite codes let team members register with a username and password. Roles (`owner`, `admin`) gate access, sessions are signed HTTP-only JWT cookies, and passwords are hashed with bcrypt (compatible with existing `Bun.password` hashes).
- **SQLite Database Management**: Export checkpointed `.sqlite` backups; import databases with automatic SQLite magic header and schema integrity checks.
- **HTTPS-Only API Enforcement**: Optional global switch in Settings to reject unencrypted HTTP requests to AI proxy endpoints, enforcing TLS encryption and inspecting `X-Forwarded-Proto` reverse proxy headers.
- **Interactive API Documentation**: Built-in Swagger/OpenAPI UI available at `/swagger` and complete integration docs in `docs/API.md`.
- **Docker Deployment**: Multi-stage Rust backend build with a slim Debian runtime and a `./data` volume for the SQLite database.

See [ARCHITECTURE.md](docs/ARCHITECTURE.md) for the module layout, request lifecycle, and engineering conventions.

---

## Project Structure

```text
TENRouter/
├── backend/                    # Rust gateway (actix-web + sqlx)
│   ├── Cargo.toml              # One crate: library + thin binary
│   ├── DESIGN.md               # Architecture decision record
│   ├── src/
│   │   ├── main.rs             # Bootstrap: env, DB, housekeeping, server, shutdown
│   │   ├── app.rs              # Route wiring shared by server and tests
│   │   ├── config.rs           # Typed environment configuration
│   │   ├── state.rs            # AppState: config, pools, HTTP client, registries
│   │   ├── error.rs            # AppError + legacy-compatible envelopes
│   │   ├── features/           # Vertical slices
│   │   │   ├── proxy/          # /v1/* proxy, routing, failover, stream, cache
│   │   │   ├── compat/         # Anthropic <-> OpenAI bridge
│   │   │   ├── providers/      # Upstreams, OAuth, Copilot, Codex, Antigravity, BB
│   │   │   ├── keys/           # Client keys + router integration keys
│   │   │   ├── models/         # Catalog, context limits, aliases
│   │   │   ├── telemetry/      # Stats, logs, active requests, retention
│   │   │   ├── tools/          # Web search + readable fetch
│   │   │   ├── mcp/            # MCP JSON-RPC server + tool registry
│   │   │   ├── admin/          # Optimizers, cache, DB export/import
│   │   │   ├── playground/     # Dashboard chat testing
│   │   │   └── auth/           # Login, users, invites
│   │   └── platform/           # Cross-cutting infrastructure
│   │       ├── db/             # Pools, migrations, models, shared repos
│   │       ├── security/       # Guards, JWT, bcrypt, sessions, client auth
│   │       ├── http/           # Middleware, OpenAPI, static dashboard
│   │       ├── pricing.rs      # Token cost estimate
│   │       ├── sse.rs          # Incremental SSE parser
│   │       ├── util.rs         # JS-compatible helpers
│   │       └── env_watch.rs    # .env reload watcher
│   └── tests/                  # Integration tests (actix_web::test)
├── web/                        # React dashboard (Tailwind 4)
│   ├── index.css               # Tailwind entry
│   ├── compiled.css            # Committed Tailwind output
│   ├── DESIGN.md               # Design system notes
│   ├── src/
│   │   ├── main.tsx            # React root
│   │   ├── app/                # Shell: App, Sidebar, Topbar, TabContent, UserMenu
│   │   ├── pages/              # One folder per tab (dashboard, keys, providers, ...)
│   │   ├── components/ui/      # Shared primitives
│   │   ├── lib/api/            # Typed API client + shared types
│   │   ├── hooks/              # Reusable hooks
│   │   └── styles/tokens.css   # Design tokens
│   ├── public/                 # Favicons, fonts, manifest
│   ├── tests/                  # Frontend tests (bun test)
│   └── dist/                   # Build output (gitignored)
├── tooling/
│   ├── build-web.ts            # Bundles the dashboard into web/dist
│   ├── check-web-budget.ts     # Enforces the JS/CSS size budget
│   ├── dev.ts                  # Builds the dashboard and runs the Rust backend
│   ├── release.ts              # Version bump + release tag
│   ├── deploy/                 # deploy.sh + systemd unit
│   └── parity/                 # Differential parity harness
├── docs/                       # Architecture, API, design, performance, deployment
├── data/                       # Local SQLite storage folder
│   └── router.db               # Persisted SQLite database (WAL mode)
├── Dockerfile                  # Multi-stage Rust + dashboard build
├── docker-compose.yml          # Volume mapping for ./data
├── biome.json                  # Formatter & linter configuration
├── .env.example                # Example environment variables
└── package.json
```

---

## Quick Start

### Prerequisites
- [Rust](https://rustup.rs) stable (see `backend/rust-toolchain.toml`).
- [Bun](https://bun.sh) (v1.1+) to build the dashboard and run frontend tests.
- Optional: Docker & Docker Compose.

### Local Development

```bash
# Clone the repository
git clone https://github.com/your-username/TENRouter.git
cd TENRouter

# Frontend/tooling dependencies
bun install

# Copy environment file
cp .env.example .env

# Build the dashboard and start the Rust backend
bun run dev
```

`bun run dev` builds the React dashboard into `web/dist` and then runs the
Rust server, restarting it when the process exits. The `.env` file is watched:
a change triggers a graceful shutdown after 300 ms so the runner can restart
with the new configuration.

Server endpoints:
- **API Root / Dashboard**: [http://localhost:3000](http://localhost:3000)
- **Interactive Swagger OpenAPI Docs**: [http://localhost:3000/swagger](http://localhost:3000/swagger)
- **Health Check**: [http://localhost:3000/health](http://localhost:3000/health)

The database lives at `DB_PATH` (default `data/router.db`). Migrations run
automatically at startup and stay compatible with databases created by the
former Bun backend.

### Tooling

| Command | Purpose |
|---|---|
| `bun run dev` | Build the dashboard and run the backend (auto-restart) |
| `bun run web:build` | Build the dashboard into `web/dist` |
| `bun run start` | Production run (`cargo run --release`) |
| `bun run rust:test` | Rust unit + integration tests |
| `bun run rust:clippy` | Clippy with `-D warnings` |
| `bun run rust:fmt` | `rustfmt` |
| `bun run parity` | Differential parity harness |
| `bun run typecheck` | TypeScript check (`tsc --noEmit`) |
| `bun test` | Frontend tests |
| `bun run lint` / `format` | Biome lint / format |
| `bun run css:build` / `css:watch` | Rebuild `web/compiled.css` |

### Security-related environment variables
- `JWT_SECRET` — optional. Leave blank to auto-generate a strong secret persisted in the database. Weak/known placeholders are ignored.
- `CORS_ORIGINS` — comma-separated allowlist of browser origins. Empty means same-origin only (recommended).
- `SETUP_TOKEN` — optional token required by the first-owner setup endpoint. Recommended when the instance is reachable from the network before setup.

---

## Releasing

Releases are tag-driven (`vX.Y.Z`):

```bash
# 1. Bump backend/Cargo.toml, commit and create the annotated tag
bun run release 1.2.3

# 2. Push the commit and the tag
git push && git push origin v1.2.3
```

The `Release` workflow (`.github/workflows/release.yml`) then:

1. validates the tag against `backend/Cargo.toml` (a tag without a matching
   version fails fast),
2. runs formatting, clippy, Rust tests, frontend typecheck/tests and lint,
3. builds the production dashboard,
4. builds the Linux x86_64 binary tarball (with dashboard and docs) and
   checksums,
5. builds and pushes `ghcr.io/<owner>/tenrouter` (tag + `latest` for stable
   releases; amd64 only by default),
6. publishes the GitHub Release with generated notes and the tarball.

The workflow can also be started manually from the Actions tab against an
existing tag. Pre-release tags (`v1.2.3-rc.1`) are marked as prereleases and do
not update `latest`.

---

## Docker Deployment

The `Dockerfile` is a multi-stage build: an `oven/bun` stage bundles the React
dashboard, a `rust:1-bookworm` stage compiles the backend, and a slim
`debian:bookworm-slim` runtime ships only the binary plus the dashboard assets.

```bash
# 1. Prepare environment
cp .env.example .env

# 2. Start container with volume mapping
docker compose up -d --build
```

`docker-compose.yml` bind-mounts `./data` to `/app/data`, so the SQLite
database (`DB_PATH=data/router.db`) survives container rebuilds.

---

## API Documentation & Clients

The interactive Swagger UI lives at `/swagger` and the machine-readable
OpenAPI document at `/swagger/openapi.json`. `docs/API.md` contains the full
integration manual with request/response examples.

The former Elysia Eden type export no longer exists with the Rust backend.
Generate a typed client from the OpenAPI document instead, for example:

```bash
bun add openapi-fetch
bunx openapi-typescript http://localhost:3000/swagger/openapi.json -o ./src/api-types.d.ts
```

```ts
import createClient from "openapi-fetch";
import type { paths } from "./api-types";

const client = createClient<paths>({ baseUrl: "http://localhost:3000" });

const { data: health } = await client.GET("/health");
const { data: keys } = await client.GET("/api/keys", {
  headers: { authorization: "Bearer your-session-or-api-key" },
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
  messages: [{ role: "user", content: "Hello Claude via TENRouter!" }],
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
