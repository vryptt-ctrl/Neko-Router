import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { env } from "../config/env";
import { runMigrations } from "./migrate";
import * as schema from "./schema";

export const DB_PATH = env.dbPath;

// Ensure data directory exists
mkdirSync(dirname(DB_PATH), { recursive: true });

export let sqlite = new Database(DB_PATH);
sqlite.run("PRAGMA journal_mode = WAL;");
sqlite.run("PRAGMA synchronous = NORMAL;");
sqlite.run("PRAGMA foreign_keys = ON;");

const WEAK_JWT_MARKERS = ["change-me", "neko-router-default-secret"];

function isStrongJwtSecret(value?: string | null): boolean {
  const v = (value || "").trim();
  if (v.length < 32) return false;
  const lower = v.toLowerCase();
  return !WEAK_JWT_MARKERS.some((marker) => lower.includes(marker));
}

function generateJwtSecret(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function ensureJwtSecret(): void {
  try {
    const row = sqlite.query("SELECT value FROM settings WHERE key = 'jwt_secret'").get() as {
      value: string;
    } | null;

    const envSecret = env.jwtSecret;

    if (!row) {
      const secret = isStrongJwtSecret(envSecret) ? envSecret : generateJwtSecret();
      sqlite.run("INSERT INTO settings (key, value, updated_at) VALUES ('jwt_secret', ?, ?)", [
        secret,
        Date.now(),
      ]);
    } else if (!isStrongJwtSecret(row.value)) {
      // Replace weak/known placeholder secrets (e.g. copied .env.example).
      sqlite.run("UPDATE settings SET value = ?, updated_at = ? WHERE key = 'jwt_secret'", [
        generateJwtSecret(),
        Date.now(),
      ]);
    }
  } catch (_e) {
    // Settings table may not exist yet during very early boot.
  }
}

export function initTablesSync(): void {
  // Apply pending schema migrations (idempotent; state lives in schema_migrations).
  runMigrations(sqlite);

  // Make sure a strong JWT secret exists before any route module reads it.
  ensureJwtSecret();
}

// Run table bootstrap synchronously immediately
initTablesSync();

export let db = drizzle(sqlite, { schema });

export async function initDatabase(): Promise<void> {
  initTablesSync();

  // Legacy single-PIN auth is removed. Purge any leftover auth settings so
  // old installations start clean and are routed to the owner setup screen.
  sqlite.run(
    "DELETE FROM settings WHERE key IN ('auth_pin_hash', 'is_default_pin', 'auth_password_hash')",
  );
}

export function reloadDatabase(): void {
  try {
    sqlite.close();
  } catch (_e) {
    // ignore
  }
  sqlite = new Database(DB_PATH);
  sqlite.run("PRAGMA journal_mode = WAL;");
  sqlite.run("PRAGMA synchronous = NORMAL;");
  sqlite.run("PRAGMA foreign_keys = ON;");
  initTablesSync();
  db = drizzle(sqlite, { schema });
}

export function checkpointWal(): void {
  sqlite.run("PRAGMA wal_checkpoint(TRUNCATE);");
}
