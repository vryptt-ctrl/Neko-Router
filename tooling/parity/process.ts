// Spawns and supervises one backend process.

import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, openSync, readFileSync } from "node:fs";

export interface RunningBackend {
  name: string;
  baseUrl: string;
  port: number;
  logPath: string;
  hasExited: () => boolean;
  tail: (lines?: number) => string;
  stop: () => Promise<void>;
}

export interface StartBackendOptions {
  name: string;
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  port: number;
  logPath: string;
  bootTimeoutMs: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function fetchHealth(baseUrl: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1000);
    try {
      const response = await fetch(`${baseUrl}/health`, { signal: controller.signal });
      return response.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

export async function startBackend(options: StartBackendOptions): Promise<RunningBackend> {
  const logFd = openSync(options.logPath, "a");
  const child: ChildProcess = spawn(options.command, options.args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdio: ["ignore", logFd, logFd],
  });

  const state: { exit: { code: number | null; signal: string | null } | null } = { exit: null };
  const exitPromise = new Promise<void>((resolve) => {
    child.once("exit", (code, signal) => {
      state.exit = { code, signal };
      resolve();
    });
    child.once("error", (error) => {
      state.exit = { code: null, signal: String(error) };
      resolve();
    });
  });

  const baseUrl = `http://127.0.0.1:${options.port}`;
  const deadline = Date.now() + options.bootTimeoutMs;
  let ready = false;
  while (Date.now() < deadline) {
    if (state.exit) break;
    if (await fetchHealth(baseUrl)) {
      ready = true;
      break;
    }
    await sleep(100);
  }

  const tail = (lines = 40): string => {
    try {
      const content = readFileSync(options.logPath, "utf8").trimEnd();
      return content.split("\n").slice(-lines).join("\n");
    } catch {
      return "<no log output>";
    }
  };

  const stop = async (): Promise<void> => {
    if (!state.exit && child.exitCode === null) {
      child.kill("SIGTERM");
      const stopped = await Promise.race([
        exitPromise.then(() => true),
        sleep(5000).then(() => false),
      ]);
      if (!stopped && child.exitCode === null) child.kill("SIGKILL");
      await Promise.race([exitPromise, sleep(2000)]);
    }
    try {
      closeSync(logFd);
    } catch {
      // already closed
    }
  };

  if (!ready) {
    await stop();
    const reason = state.exit
      ? `process exited (code=${String(state.exit.code)}, signal=${String(state.exit.signal)})`
      : `did not answer /health within ${options.bootTimeoutMs}ms`;
    throw new Error(
      `Failed to boot ${options.name}: ${reason}\n--- ${options.logPath} ---\n${tail()}`,
    );
  }

  return {
    name: options.name,
    baseUrl,
    port: options.port,
    logPath: options.logPath,
    hasExited: () => Boolean(state.exit),
    tail,
    stop,
  };
}
