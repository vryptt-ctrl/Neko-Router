# Architecture

Neko-Router is a single Rust process (`actix-web`) that serves three things:

1. An **AI gateway** (`/v1/*`) for OpenAI- and Anthropic-compatible clients.
2. A **management API** (`/api/*`) protected by sessions or router keys.
3. A **React dashboard**, prebuilt into `web/dist` and served as static
   files with an SPA fallback.

Data lives in SQLite in WAL mode, accessed through `sqlx`. The Rust rewrite
replaced the former Bun/Elysia backend; `backend/DESIGN.md` is the decision
record for the migration.

## Backend layout

The crate is organized as **vertical feature slices** on top of a shared
`platform` layer. A feature owns its HTTP handlers, domain logic and SQL; the
platform layer owns everything cross-cutting.

```text
backend/src/
├── main.rs               # Bootstrap: env, DB, backfill, housekeeping, server, shutdown
├── app.rs                # Shared route wiring (server + integration tests)
├── config.rs             # Typed environment configuration
├── state.rs              # AppState: config, pools, HTTP client, registries
├── error.rs              # AppError + legacy-compatible envelopes
├── features/
│   ├── proxy/            # /v1/* proxy: routes, service (openai, anthropic,
│   │                     # stream, cache, adapters), routing, failover
│   ├── compat/           # Anthropic <-> OpenAI request/response/SSE bridge
│   ├── providers/        # Upstream CRUD, OAuth, Copilot, Antigravity, Codex, BandelBanget
│   ├── keys/             # Client/secret keys + router integration keys
│   ├── models/           # Model catalog, context limits, public aliases
│   ├── telemetry/        # Recording, aggregates, active requests, retention
│   ├── tools/            # Web search and readable-content fetching
│   ├── mcp/              # MCP JSON-RPC server + tool registry per domain
│   ├── admin/            # Optimizers, cache helpers, database export/import
│   ├── playground/       # Dashboard chat testing endpoints
│   └── auth/             # Login, users, invites
└── platform/
    ├── db/               # Read/write pools, migrations, row models, shared repos
    ├── security/         # Guards, JWT, bcrypt, rate limit, sessions, client auth
    ├── http/             # Middleware, OpenAPI/Swagger, static dashboard serving
    ├── pricing.rs        # Token cost estimate
    ├── sse.rs            # Incremental SSE parser
    ├── util.rs           # JS-compatible helpers (truthiness, number/string parsing)
    └── env_watch.rs      # `.env` reload watcher
```

### Request lifecycle (AI proxy)

1. `features/proxy/routes.rs` authenticates the client key
   (`platform/security/client_auth.rs`) and enforces the HTTPS-only policy.
2. `features/proxy/service/{openai,anthropic}.rs` picks the native path and
   falls back to the cross-format bridge when needed (including retryable
   upstream errors).
3. `features/proxy/routing.rs` selects provider candidates (permissions,
   enabled models, round-robin, self-loop protection) and
   `features/proxy/failover.rs` orders keys and decides which upstream statuses
   are retryable.
4. Streaming responses are forwarded byte-identical while an SSE parser feeds
   `features/telemetry` (usage, cached tokens, duration, active requests).
5. `features/compat` translates requests, responses and SSE between OpenAI and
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
web/
├── index.css             # Tailwind entry (@source ./src)
├── compiled.css          # Committed Tailwind output
├── DESIGN.md             # Design system notes
├── src/
│   ├── main.tsx          # React root
│   ├── app/              # App, Sidebar, Topbar, TabContent, Header, UserMenu
│   ├── pages/            # One folder per tab, flat
│   │   ├── dashboard/ keys/ providers/ models/ telemetry/
│   │   ├── settings/ access/ playground/ auth/
│   ├── components/ui/    # Shared primitives (Button, Input, Modal, Table, ...)
│   ├── lib/api/          # Typed API client + shared response types
│   ├── hooks/            # useAutoRefresh, useTheme, useCopyToClipboard
│   └── styles/tokens.css # Design tokens
├── public/               # Favicons, fonts and manifest
├── tests/                # bun test UI primitive tests
└── dist/                 # Build output (gitignored)
```

Convention: a page component owns state and API calls; sibling files in the
same page folder are presentational. Shared primitives only live in
`components/ui`, shared types in `lib/api/types.ts`.

## Building and serving the dashboard

- `bun run web:build` (`tooling/build-web.ts`) bundles `web/src/main.tsx` with
  `Bun.build` into `web/dist` (content-hashed `_web/main.<hash>.js`, CSS chunks,
  public assets and `index.html`).
- The Rust `platform/http/web.rs` module serves that directory and falls back
  to `index.html` for client-side routes. Non-GET/HEAD requests get a plain 404.
- `bun run dev` builds the dashboard and then runs the backend.

## Conventions

- **Rust style**: `cargo fmt`; clippy must stay clean (`-D warnings`).
- **Errors**: API errors use the OpenAI envelope for `/v1/chat/*` and the
  Anthropic envelope for `/v1/messages*`, with the exact upstream/legacy shape.
- **Migrations**: append to `backend/src/platform/db/migrations.rs`; never edit
  an applied migration or reuse its ID.
- **Tests**: `cargo test --all-targets` in `backend/` (unit + integration with
  `actix_web::test` and mock upstream servers). Frontend tests: `bun test`.
- **Parity**: `tooling/parity/` runs the legacy and Rust backends against two
  copies of the same SQLite snapshot and diffs normalized responses.

## Tooling

| Command | Purpose |
|---|---|
| `bun run dev` | Build dashboard + run backend with restart |
| `bun run web:build` | Build the dashboard into `web/dist` |
| `bun run start` | Production run (`cargo run --release`) |
| `bun run rust:test` | Rust unit + integration tests |
| `bun run rust:clippy` | Clippy with `-D warnings` |
| `bun run rust:fmt` | `rustfmt` |
| `bun run parity` | Differential parity harness |
| `bun run typecheck` | TypeScript check (dashboard/tooling) |
| `bun test` | Frontend tests |
| `bun run lint` / `format` | Biome |
| `bun run css:build` / `css:watch` | Tailwind CSS |

CI: `.github/workflows/rust.yml` runs formatting, clippy and tests.
