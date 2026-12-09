import type { Database } from "bun:sqlite";
import { migrations } from "./migrations";

export interface Migration {
  /** Stable, ordered id recorded in schema_migrations. */
  id: string;
  up: (db: Database) => void;
}

/**
 * Applies every pending migration exactly once. Safe to call on every boot:
 * already-applied migrations are skipped, and each migration runs in its own
 * transaction.
 *
 * Returns the number of migrations applied.
 */
export function runMigrations(db: Database): number {
  db.run(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);

  const applied = new Set(
    (db.query("SELECT id FROM schema_migrations").all() as { id: string }[]).map((row) => row.id),
  );

  let count = 0;
  for (const migration of migrations) {
    if (applied.has(migration.id)) continue;

    const apply = db.transaction(() => {
      migration.up(db);
      db.run("INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)", [
        migration.id,
        Date.now(),
      ]);
    });
    apply();
    count++;
  }

  return count;
}
