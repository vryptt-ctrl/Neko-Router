import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { runMigrations } from "../src/db/migrate";
import { migrations } from "../src/db/migrations";

function tableNames(db: Database): Set<string> {
  const rows = db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
    name: string;
  }[];
  return new Set(rows.map((row) => row.name));
}

function columnNames(db: Database, table: string): string[] {
  const rows = db.query(`PRAGMA table_info("${table}")`).all() as { name: string }[];
  return rows.map((row) => row.name);
}

function indexNames(db: Database): Set<string> {
  const rows = db.query("SELECT name FROM sqlite_master WHERE type = 'index'").all() as {
    name: string;
  }[];
  return new Set(rows.map((row) => row.name));
}

describe("runMigrations", () => {
  test("creates the full baseline schema on a fresh database", () => {
    const db = new Database(":memory:");
    expect(runMigrations(db)).toBe(migrations.length);

    const tables = tableNames(db);
    for (const table of [
      "settings",
      "users",
      "invites",
      "api_keys",
      "client_keys",
      "upstream_keys",
      "telemetry_logs",
      "usage_stats",
      "usage_meta",
      "tool_logs",
      "response_cache",
      "model_aliases",
      "schema_migrations",
    ]) {
      expect(tables.has(table)).toBe(true);
    }

    expect(columnNames(db, "telemetry_logs")).toContain("cached_tokens");
    expect(columnNames(db, "client_keys")).toContain("allowed_providers");
    expect(indexNames(db).has("idx_telemetry_created_at")).toBe(true);
  });

  test("is idempotent", () => {
    const db = new Database(":memory:");
    runMigrations(db);
    expect(runMigrations(db)).toBe(0);
    const applied = db.query("SELECT COUNT(*) AS count FROM schema_migrations").get() as {
      count: number;
    };
    expect(applied.count).toBe(migrations.length);
  });

  test("reconciles a legacy database without losing data", () => {
    const db = new Database(":memory:");
    db.run(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
      CREATE TABLE client_keys (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE,
        is_active INTEGER NOT NULL DEFAULT 1, rate_limit INTEGER,
        created_at INTEGER NOT NULL, last_used_at INTEGER
      );
      CREATE TABLE upstream_keys (
        id TEXT PRIMARY KEY, provider TEXT NOT NULL, name TEXT NOT NULL,
        api_key TEXT NOT NULL, base_url TEXT, is_active INTEGER NOT NULL DEFAULT 1,
        weight INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE telemetry_logs (
        id TEXT PRIMARY KEY, client_key_id TEXT, client_key_name TEXT, upstream_key_id TEXT,
        provider TEXT NOT NULL, endpoint TEXT NOT NULL, model TEXT NOT NULL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0, completion_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0, status_code INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL DEFAULT 0, is_streaming INTEGER NOT NULL DEFAULT 0,
        error_message TEXT, created_at INTEGER NOT NULL
      );
      INSERT INTO client_keys (id, name, key, is_active, created_at)
        VALUES ('ck_old', 'legacy key', 'sk-old', 1, 1);
    `);

    expect(runMigrations(db)).toBe(migrations.length);

    expect(columnNames(db, "client_keys")).toContain("api_key_id");
    expect(columnNames(db, "client_keys")).toContain("token_limit");
    expect(columnNames(db, "client_keys")).toContain("used_tokens");
    expect(columnNames(db, "client_keys")).toContain("allowed_providers");
    expect(columnNames(db, "client_keys")).toContain("round_robin_providers");
    expect(columnNames(db, "client_keys")).toContain("is_follow_upstream");
    expect(columnNames(db, "upstream_keys")).toContain("api_keys");
    expect(columnNames(db, "upstream_keys")).toContain("models");
    expect(columnNames(db, "upstream_keys")).toContain("round_robin");
    expect(columnNames(db, "upstream_keys")).toContain("prefix");
    expect(columnNames(db, "upstream_keys")).toContain("follow_upstream");
    expect(columnNames(db, "telemetry_logs")).toContain("cached_tokens");
    expect(indexNames(db).has("idx_client_keys_api_key_id")).toBe(true);

    const row = db.query("SELECT name FROM client_keys WHERE id = 'ck_old'").get() as {
      name: string;
    };
    expect(row.name).toBe("legacy key");
  });
});
