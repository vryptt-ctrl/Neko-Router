// Development runner: builds the React dashboard once, then runs the Rust
// backend (which serves `src/web/dist` and reloads on `.env` changes).
//
// The backend process is restarted automatically when it exits.

import { spawn } from "node:child_process";

console.log("\x1b[36m%s\x1b[0m", "🐱 [Neko-Router] Starting Rust backend + dashboard...");
console.log(
  "\x1b[32m%s\x1b[0m",
  "• Dashboard: http://localhost:3000 (rebuild with `bun run web:build`)\n",
);

const isWindows = process.platform === "win32";
const bunCmd = isWindows ? "bun.exe" : "bun";
const cargoCmd = isWindows ? "cargo.exe" : "cargo";

let isShuttingDown = false;
let server: ReturnType<typeof spawn> | null = null;

const startServer = () => {
  if (isShuttingDown) return;
  server = spawn(cargoCmd, ["run", "--manifest-path", "backend/Cargo.toml"], {
    stdio: "inherit",
    shell: isWindows,
    env: { ...process.env, NODE_ENV: "development" },
  });

  server.on("exit", () => {
    if (!isShuttingDown) {
      console.log("\x1b[32m%s\x1b[0m", "[Server] Restarting...");
      setTimeout(startServer, 500);
    }
  });
};

const build = spawn(bunCmd, ["scripts/build-web.ts"], {
  stdio: "inherit",
  shell: isWindows,
  env: { ...process.env, NODE_ENV: "development" },
});

build.on("exit", (code) => {
  if (code !== 0) {
    console.error("[Web] dashboard build failed");
    process.exit(code ?? 1);
  }
  startServer();
});

const cleanup = () => {
  isShuttingDown = true;
  try {
    server?.kill();
  } catch (_e) {
    // ignore
  }
  process.exit(0);
};

process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);
process.on("exit", () => {
  isShuttingDown = true;
});
