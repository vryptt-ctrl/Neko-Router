FROM oven/bun:alpine

WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

# Install dependencies first so this layer is cached across source changes.
# No lockfile is committed, so a plain `bun install` is used (a frozen install
# would fail). Dev dependencies are not needed at runtime: the frontend is
# bundled by Bun from committed sources and `src/web/compiled.css`.
COPY package.json ./
RUN bun install --production

# Application sources (see .dockerignore for exclusions).
COPY . .

# SQLite database lives here by default (DB_PATH=data/router.db).
RUN mkdir -p data

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# No --watch in production: it keeps a file watcher (and extra memory) alive.
CMD ["bun", "src/index.ts"]
