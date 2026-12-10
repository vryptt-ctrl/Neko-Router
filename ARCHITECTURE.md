# Architecture

Neko-Router is a single Rust process (`actix-web`) that serves three things:

1. An **AI gateway** (`/v1/*`) for OpenAI- and Anthropic-compatible clients.
2. A **management API** (`/api/*`) protected by sessions or router keys.
3. A **React dashboard**, prebuilt into `src/web/dist` and served as static
   files with an SPA fallback.

Data lives in SQLite in WAL mode, accessed through `sqlx`. The Rust rewrite
replaced the former Bun/Elysia backend; `backend/DESIGN.md` is the decision
record for the migration.

## Backend layout

```text
backend/src/
├── main.rs               # Bootstrap: env, DB, backfill, housekeeping, server, shutdown
├── app.rs                # Shared route wiring (server + integration tests)
├── config.rs             # Typed environment configuration
├── state.rs              # AppState: config, pools, HTTP client, registries
├── auth/                 # JWT sessions, bcrypt, guards, rate limiting
│   ├── guards.rs         # Session / router key / client key extraction
│   ├── jwt.rs            # HS256 claims: sub, role, tv, exp
│   ├── password.rs       # bcrypt hash/verify (compatible with Bun.password)
│   └── session.rs        # `session` cookie helpers
├── db/
│   ├── mod.rs            # Read pool (8) + write pool (1), WAL pragmas
│   ├── migrations.rs     # Same IDs as the legacy TS migrations
│   ├── models.rs         # Row types + public DTOs
│   └── repo/             # SQL per domain (users, keys, upstreams, telemetry, ...)
├── routes/               # /api/*, /v1/*, /mcp, /swagger
├── services/
│   ├── proxy/            # Native OpenAI/Anthropic paths, cache, adapters, SSE telemetry
│   ├── compat/           │ Anthropic <-> OpenAI request/response/SSE bridge
│   ├── routing.rs        # Upstream selection, round-robin, model resolution
│   ├── failover.rs       # Retryable statuses and key ordering
│   ├── model_catalog.rs  # Model listing, status & capabilities
│   ├── optimizer.rs      # Prompt optimizers, cache helpers, HTTPS policy
│   ├── telemetry/        # Recording, aggregates, active requests, retention
│   ├── tools/            # Web search and readable-content fetching
│   ├── mcp/              # MCP JSON-RPC server and tools
│   └── ...               # auth, copilot, codex, antigravity, bandelbanget
├── docs.rs               # OpenAPI document + Swagger UI
├── shared/               # Token pricing
└── web/                  # Dashboard static serving + SPA fallback
```

### Request lifecycle (AI proxy)

1. `routes/proxy.rs` authenticates the client key (`services/client_auth.rs`)
   and enforces the HTTPS-only policy.
2. `services/proxy/{openai,anthropic}.rs` picks the native path and falls back
   to the cross-format bridge when needed (including retryable upstream errors).
3. `services/routing.rs` selects provider candidates (permissions, enabled
   models, round-robin, self-loop protection) and `services/failover.rs` orders
   keys and decides which upstream statuses are retryable.
4. Streaming responses are forwarded byte-identical while an SSE parser feeds
   `services/telemetry` (usage, cached tokens, duration, active requests).
5. `services/compat` translates requests, responses and SSE between OpenAI and
   Anthropic formats for bridged requests.

### Data access

- A read pool (multiple connections) and a single-connection write pool share
  one SQLite file: WAL allows concurrent readers with one writer.
- `schema_migrations` uses the same IDs as the legacy TypeScript runner, so an
  existing `data/router.db` boots without re-applying anything.
- Telemetry writes are fire-and-forget tasks serialized by the write pool;
  the proxy hot path never blocks on them.

## Frontend layout

```text
src/web/
├── main.tsx              # React root
├── App.tsx               # Tab routing, auth screens, app shell
├── lib/api/              # Typed API client + shared response types
├── hooks/                # useAutoRefresh, useTheme, useCopyToClipboard
├── components/ui/        # Shared primitives (Button, Input, Modal, Toast, ...)
├── components/
│   ├── <Feature>Tab.tsx  # Orchestrator for each page (state + handlers)
│   └── <feature>/        # Presentational subcomponents for that page
└── public/               # Favicons, fonts and manifest
```

Convention: a tab component owns state and API calls; subcomponents in the
matching folder receive props and render UI. Shared types live in
`lib/api/types.ts`.

## Building and serving the dashboard

- `bun run web:build` (`scripts/build-web.ts`) bundles `src/web/main.tsx` with
  `Bun.build` into `src/web/dist` (`_web/main.js`, `_web/main.css`, public
  assets and `index.html`).
- The Rust `web` module serves that directory and falls back to `index.html`
  for client-side routes. Non-GET/HEAD requests get a plain 404.
- `bun run dev` builds the dashboard and then runs the backend.

## Conventions

- **Rust style**: `cargo fmt`; clippy must stay clean (`-D warnings`).
- **Errors**: API errors use the OpenAI envelope for `/v1/chat/*` and the
  Anthropic envelope for `/v1/messages*`, with the exact upstream/legacy shape.
- **Migrations**: append to `backend/src/db/migrations.rs`; never edit an
  applied migration or reuse its ID.
- **Tests**: `cargo test --all-targets` in `backend/` (unit + integration with
  `actix_web::test` and mock upstream servers). Frontend tests: `bun test`.
- **Parity**: `scripts/parity/` runs the legacy and Rust backends against two
  copies of the same SQLite snapshot and diffs normalized responses.

## Tooling

| Command | Purpose |
|---|---|
| `bun run dev` | Build dashboard + run backend with restart |
| `bun run web:build` | Build the dashboard into `src/web/dist` |
| `bun run start` | Production run (`cargo run --release`) |
| `bun run rust:test` | Rust unit + integration tests |
| `bun run rust:clippy` | Clippy with `-D warnings` |
| `bun run rust:fmt` | `rustfmt` |
| `bun run parity` | Differential parity harness |
| `bun run typecheck` | TypeScript check (frontend/scripts) |
| `bun test` | Frontend tests |
| `bun run lint` / `format` | Biome |
| `bun run css:build` / `css:watch` | Tailwind CSS |

CI: `.github/workflows/rust.yml` runs formatting, clippy and tests.
