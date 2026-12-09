import type { Database } from "bun:sqlite";
import type { Migration } from "../migrate";

function hasColumn(db: Database, table: string, column: string): boolean {
  const columns = db.query(`PRAGMA table_info("${table}")`).all() as { name: string }[];
  return columns.some((col) => col.name === column);
}

function addColumnIfMissing(db: Database, table: string, column: string, definition: string): void {
  if (hasColumn(db, table, column)) return;
  db.run(`ALTER TABLE "${table}" ADD COLUMN ${definition};`);
}

// Columns introduced after the first public schema. Old databases get them
// here; fresh databases already have them from the baseline.
export const migration002LegacyColumns: Migration = {
  id: "002-legacy-columns",
  up: (db: Database) => {
    addColumnIfMissing(db, "client_keys", "api_key_id", "api_key_id TEXT");
    addColumnIfMissing(db, "client_keys", "token_limit", "token_limit INTEGER");
    addColumnIfMissing(db, "client_keys", "used_tokens", "used_tokens INTEGER NOT NULL DEFAULT 0");
    addColumnIfMissing(
      db,
      "client_keys",
      "allowed_providers",
      "allowed_providers TEXT NOT NULL DEFAULT '[]'",
    );
    addColumnIfMissing(
      db,
      "client_keys",
      "round_robin_providers",
      "round_robin_providers INTEGER NOT NULL DEFAULT 1",
    );
    addColumnIfMissing(
      db,
      "client_keys",
      "is_follow_upstream",
      "is_follow_upstream INTEGER NOT NULL DEFAULT 0",
    );

    addColumnIfMissing(db, "upstream_keys", "api_keys", "api_keys TEXT");
    addColumnIfMissing(db, "upstream_keys", "models", "models TEXT");
    addColumnIfMissing(
      db,
      "upstream_keys",
      "round_robin",
      "round_robin INTEGER NOT NULL DEFAULT 1",
    );
    addColumnIfMissing(db, "upstream_keys", "prefix", "prefix TEXT");
    addColumnIfMissing(
      db,
      "upstream_keys",
      "follow_upstream",
      "follow_upstream INTEGER NOT NULL DEFAULT 0",
    );

    addColumnIfMissing(
      db,
      "telemetry_logs",
      "cached_tokens",
      "cached_tokens INTEGER NOT NULL DEFAULT 0",
    );
  },
};
