# syntax=docker/dockerfile:1

# ---- Builder: dashboard ---------------------------------------------------
FROM oven/bun:1 AS web-builder

WORKDIR /web
COPY package.json ./
RUN bun install
COPY src/web ./src/web
COPY src/shared ./src/shared
COPY scripts/build-web.ts ./scripts/build-web.ts
RUN bun run web:build

# ---- Builder: compile the Rust backend ------------------------------------
FROM rust:1-bookworm AS builder

WORKDIR /build

# Cargo manifest first so dependency compilation is cached across source edits.
COPY backend/Cargo.toml backend/Cargo.lock backend/rust-toolchain.toml ./backend/
RUN mkdir -p backend/src \
    && printf 'fn main() {}\n' > backend/src/main.rs \
    && printf '' > backend/src/lib.rs \
    && cargo build --release --manifest-path backend/Cargo.toml \
    && rm -rf backend/src

COPY backend ./backend
RUN cargo build --release --manifest-path backend/Cargo.toml

# ---- Runtime: slim Debian with the single binary --------------------------
FROM debian:bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DB_PATH=data/router.db

COPY --from=builder /build/backend/target/release/neko-router /usr/local/bin/neko-router
COPY --from=web-builder /web/src/web/dist /app/src/web/dist

# SQLite database lives here by default (DB_PATH=data/router.db).
RUN mkdir -p /app/data

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT:-3000}/health" || exit 1

CMD ["neko-router"]
