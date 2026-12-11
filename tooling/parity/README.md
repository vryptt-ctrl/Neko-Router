# Differential parity harness

> Note: the legacy Bun/Elysia backend was removed from the tree after the Rust
> cutover. `live` mode still works when `--legacy-entry` points at a pre-cutover
> checkout (or a saved copy); `--golden` mode compares the Rust backend against
> a recorded golden snapshot without the legacy stack.

Compares the legacy Bun/Elysia backend (`src/`) with the Rust rewrite
(`backend/`) over the same request matrix. Both processes run at the same time
against **separate copies of one SQLite snapshot** and against a deterministic
mock upstream, so a single request never has two writers on one database file.

```
tooling/parity/
├── run.ts            CLI + orchestration
├── scenario.ts       fixtures and request matrix
├── runner.ts         executes a step list against one backend
├── client.ts         HTTP client, SSE parser, captures/cookies
├── mock-upstream.ts  deterministic OpenAI/Anthropic mock provider
├── normalize.ts      non-deterministic value normalization
├── compare.ts        deep diff + readable report
├── snapshot.ts       SQLite snapshot/copy helpers
└── process.ts        spawn, health-wait and shutdown
```

## Requirements

- [Bun](https://bun.sh) for the harness and the legacy backend
- A Rust toolchain (`cargo`) for the new backend
- Dependencies for the legacy backend: `bun install`

The harness itself only uses Bun/Node built-ins (`fetch`, `node:http`,
`node:child_process`, `node:fs`, ...). No extra packages are required.

## Build / run the two backends

The harness starts both backends itself; you only need to build them first.

```bash
# legacy backend: nothing to build, just install dependencies
bun install

# Rust backend
cargo build --manifest-path backend/Cargo.toml
# binary: backend/target/debug/neko-router
```

Then:

```bash
bun tooling/parity/run.ts
# or
bun run parity
```

The harness boots the legacy backend on `127.0.0.1:3100` and the Rust backend
on `127.0.0.1:3200` (override with `--legacy-port` / `--rust-port`). It waits
for `/health`, runs the scenario, prints a report and exits non-zero when any
step differs.

## Database snapshot

By default the harness creates a fresh empty SQLite database, copies it for
each backend, and lets each backend run its own migrations. This keeps
first-owner setup deterministic.

To run against real data, pass a snapshot source:

```bash
bun tooling/parity/run.ts --snapshot data/router.db
```

The source is snapshotted once (`VACUUM INTO` via `bun:sqlite`, falling back to
the `sqlite3` CLI, then to a raw copy including `-wal`/`-shm`), and the snapshot
is copied to `legacy.db` and `rust.db`. The seed assumes an owner-less
database, because it performs first-owner setup through `/api/auth/setup`.

## What is covered

Setup (seeded through the management API on both sides):

- first owner via `POST /api/auth/setup`, then login
- router integration key (`nr-api-...`)
- one OpenAI upstream and one Anthropic upstream, both pointed at the local
  mock upstream
- one client key (`sk-neko-...`) allowed to use both upstreams
- deterministic optimizer/security settings (cache off)

Matrix:

- auth: `status`, `me`, anonymous/invalid-token cases
- users and invites: list, self-protection errors, invite create/list/register,
  user update/delete, invite revoke
- client keys: list, create, patch, rotate, adjust quota, reset quota, delete
- router keys: list, create, patch, rotate, delete, router-key authentication
- upstreams: list, detail, patch, model toggle, create/delete
- models: `/api/models` (public and key-scoped), `/v1/models`,
  `/v1/models/status`
- admin settings: read/update optimizations, cache clear
- proxy: `/v1/chat/completions` and `/v1/messages`, non-stream and stream,
  plus `/v1/messages/count_tokens`
- telemetry: active requests, stats, request logs, tool logs (after a settle
  delay so async writers have flushed)

## Normalization

Before comparing, the harness rewrites values that legitimately differ between
two processes: generated ids (`ck_...`, `up_...`, `usr_...`, `key_...`,
`modelperm-...`), JWTs and API key tails, wall-clock timestamps, measured
durations/latency/TPS, and the random `code` of invites. JSON is compared
structurally (object key order is irrelevant); SSE streams are parsed into
events and each event's JSON payload is normalized the same way.
`--filter` narrows what is compared, but every step still runs so captured
ids stay available.

Telemetry log rows and model-stat rows are sorted before comparison: rows
written in the same millisecond have no documented order.

## Golden snapshots and reports

Record the legacy side once and compare the Rust side later (useful in CI
where the Bun stack is not installed). Golden snapshots store normalized
bodies, so tokens, keys and timestamps never end up in the file:

```bash
# run both, refresh tooling/parity/golden.json from the legacy side
bun tooling/parity/run.ts --update

# compare only the Rust backend against the stored snapshot
bun tooling/parity/run.ts --golden
```

Write the readable report to a file:

```bash
bun tooling/parity/run.ts --report /tmp/parity-report.md
```

Keep the temporary directory (database copies + backend logs) for debugging:

```bash
bun tooling/parity/run.ts --keep
```

## Options

```
--snapshot <path>     SQLite database to copy for both backends
--legacy-port <n>     Port for the Bun backend (default: 3100)
--rust-port <n>       Port for the Rust backend (default: 3200)
--legacy-entry <p>    Entry file for the Bun backend (default: src/index.ts)
--rust-bin <path>     Rust binary (default: backend/target/{debug,release}/neko-router)
--filter <text>       Only compare steps whose name contains <text>
--report <path>       Write the readable report to a file
--update              Refresh tooling/parity/golden.json from the legacy backend
--golden [path]       Compare Rust against a golden snapshot (skips the Bun backend)
--keep                Keep the temporary work directory
--boot-timeout <ms>   Backend boot timeout (default: 60000)
--verbose             Print every request as it runs
```

Environment overrides: `BUN_BIN`, `RUST_BIN`, `PARITY_LEGACY_PORT`,
`PARITY_RUST_PORT`, `PARITY_BOOT_TIMEOUT_MS`, `RUST_LOG`.
