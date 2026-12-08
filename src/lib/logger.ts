import { env } from "../config/env";

type LogLevel = "debug" | "info" | "warn" | "error";

// Debug noise is only useful during local development.
const debugEnabled = !env.isProduction;

function emit(level: LogLevel, args: unknown[]): void {
  if (level === "debug" && !debugEnabled) return;
  const sink = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  sink(`[${level}]`, ...args);
}

/**
 * Minimal leveled logger. Prefer this over raw console calls in new code so
 * verbosity can be controlled in one place.
 */
export const logger = {
  debug: (...args: unknown[]) => emit("debug", args),
  info: (...args: unknown[]) => emit("info", args),
  warn: (...args: unknown[]) => emit("warn", args),
  error: (...args: unknown[]) => emit("error", args),
};
