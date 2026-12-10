# Architecture

Neko-Router is a single Bun process that serves three things:

1. An **AI gateway** (`/v1/*`) for OpenAI- and Anthropic-compatible clients.
2. A **management API** (`/api/*`) protected by sessions or router keys.
3. A **React dashboard**, bundled in memory at startup by `Bun.build`.

A Rust rewrite of the backend lives in `backend/` (actix-web + sqlx) and is
being brought to feature parity; the Bun process remains the reference during
the parallel run.

Data lives in SQLite (`bun:sqlite`) in WAL mode, accessed through Drizzle ORM.

## Backend layout

```
src/
├── index.ts              # Bootstrap: env, DB, retention, frontend preheat, routes, listen
├── config/env.ts         # Typed environment configuration (single source)
├── db/
│   ├── index.ts          # Connection, WAL pragmas, JWT secret bootstrap
│   ├── schema.ts         # Drizzle table definitions
│   ├── migrate.ts        # Numbered migration runner (schema_migrations)
│   └── migrations/       # Ordered, append-only SQL migrations
├── lib/                  # Framework-light helpers
│   ├── http.ts           # Credential extraction & OpenAI/Anthropic error envelopes
│   ├── sse.ts            # Incremental SSE line reader
│   └── logger.ts         # Leveled logger
├── middleware/
│   ├── auth.ts           # Session cookie / bearer JWT / router API key guard
│   └── security.ts       # CSP, HSTS, frame and content-type headers
├── routes/               # Elysia route modules
│   ├── proxy.ts          # /v1 entrypoints (OpenAI + Anthropic formats)
│   ├── keys/             # Client key CRUD, rotation, quotas, provider toggles
│   ├── upstreams/        # Provider CRUD, OAuth flows, models, key pool
│   └── ...               # auth, users, invites, models, admin, tools, playground
├── services/
│   ├── proxy/            # Request paths, streaming telemetry, cache replay, adapters
│   ├── compat/           # Anthropic <-> OpenAI translation (request/response/SSE)
│   ├── telemetry/        # Recording, aggregates, active requests, retention
│   ├── tools/            # Web search engines and readable-content fetching
│   ├── router.ts         # Upstream selection, round-robin, model resolution
│   ├── optimizer.ts      # Prompt optimizers and exact response cache
│   └── ...               # auth, upstream adapters (copilot, codex, antigravity, bandelbanget)
└── shared/token-pricing.ts # Token cost table shared by backend and dashboard
```

### Request lifecycle (AI proxy)

1. `routes/proxy.ts` authenticates the client key (`services/client-auth.ts`).
2. `services/proxy.ts` picks the path: native OpenAI, native Anthropic, or the
   cross-format bridge when no provider of the requested format is available.
3. `services/router.ts` selects provider candidates (permissions, enabled
   models, round-robin, self-loop protection) and `services/failover.ts`
   orders keys and decides which upstream statuses are retryable.
4. The chosen path streams the upstream body through a `TransformStream`
   (`services/proxy/stream-telemetry.ts`) so chunks reach the client
   immediately while usage is parsed for telemetry.
5. `services/telemetry` records per-request logs and lifetime aggregates.

## Rust backend (`backend/`)

`backend/` is a single Rust crate (library + thin binary, `actix-web` +
`sqlx`) that reimplements the Bun backend as a drop-in replacement. The
decision record lives in `backend/DESIGN.md`.

```text
backend/src/
├── main.rs          # env, DB init, housekeeping, HTTP server, graceful shutdown
├── app.rs           # shared route/middleware wiring (also used by tests)
├── config.rs        # typed env, same parsing rules as src/config/env.ts
├── state.rs         # AppState: config, read/write pools, HTTP client, registries
├── auth/            # bcrypt, JWT, session/router/client guards, rate limits
├── db/              # read/write pools, migrations, models, repo/*
├── routes/          # /api/* management API + /v1/* proxy entrypoints
├── services/        # proxy pipeline, routing/failover, optimizer, telemetry, compat
├── middleware/      # security headers
├── shared/          # token pricing and other cross-cutting types
└── web/             # static dashboard + SPA fallback
```

Runtime notes:

- The bootstrap runs retention housekeeping on startup and then hourly:
  `telemetry_logs`/`tool_logs` follow `TELEMETRY_RETENTION_HOURS` (0 keeps
  everything), while `response_cache` always drops expired rows and trims to
  1000 entries, oldest first.
- `.env` is polled with a 300 ms debounce; a change triggers a graceful
  shutdown so the supervisor restarts the process with fresh configuration.
- `DB_PATH` defaults to `data/router.db`. Both backends share the schema but
  must never write the same SQLite file concurrently.

### Running both backends during migration

```bash
# Bun reference (dashboard + API) on :3000
bun run dev

# Rust backend on :3200 against a separate copy of the database
cd backend && DB_PATH=../data/router-rust.db PORT=3200 cargo run
```

The parity harness is planned under `scripts/parity/`; until it exists, point
clients at one backend at a time and diff responses manually. Keep the
dashboard on the Bun backend until the Rust API reaches parity.

### Rust tooling

| Command (in `backend/`) | Purpose |
|---|---|
| `cargo check --all-targets` | Fast type check |
| `cargo test` | Unit + integration tests |
| `cargo fmt` / `cargo fmt --check` | Format / verify formatting |
| `cargo clippy -- -D warnings` | Lints, warnings are errors |

CI: `.github/workflows/rust.yml` runs formatting, clippy and tests; the
existing `.github/workflows/ci.yml` keeps the Bun checks green.

## Frontend layout

```
src/web/
├── main.tsx              # React root
├── App.tsx               # Tab routing, auth screens, app shell
├── lib/api/              # Typed API client + shared response types
├── hooks/                # useAutoRefresh, useTheme, useCopyToClipboard
├── components/ui/        # Shared primitives (Button, Input, Modal, Toast, ...)
├── components/
│   ├── <Feature>Tab.tsx  # Orchestrator for each page (state + handlers)
│   └── <feature>/        # Presentational subcomponents for that page
└── public/               # Favicons and manifest
```

Convention: a tab component owns state and API calls; subcomponents in the
matching folder receive props and render UI. Shared types live in
`lib/api/types.ts`.

## Conventions

- **Imports**: relative paths, double quotes, semicolons (enforced by Biome).
- **Errors**: API errors use the OpenAI envelope for `/v1/chat/*` and the
  Anthropic envelope for `/v1/messages*`.
- **Migrations**: append new files to `db/migrations`; never edit an applied one.
- **Types**: `tsc --noEmit` must stay clean; avoid new `any` at module boundaries.
- **Tests**: `bun test` (see `tests/`), integration tests exercise Elysia route
  modules directly through `app.handle(new Request(...))`.

## Tooling

| Command | Purpose |
|---|---|
| `bun run dev` | Development server with reload |
| `bun start` | Production server |
| `bun run typecheck` | TypeScript check |
| `bun test` | Unit & integration tests |
| `bun run lint` / `lint:fix` | Biome checks |
| `bun run format` / `format:check` | Biome formatting |
| `bun run css:build` / `css:watch` | Rebuild `web/compiled.css` from `web/index.css` |
