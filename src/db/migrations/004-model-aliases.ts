import type { Database } from "bun:sqlite";
import type { Migration } from "../migrate";

// Public model aliases: a client-facing name that resolves to a real model id
// before upstream selection.
export const migration004ModelAliases: Migration = {
  id: "004-model-aliases",
  up: (db: Database) => {
    db.run(`
      CREATE TABLE IF NOT EXISTS model_aliases (
        alias TEXT PRIMARY KEY,
        target TEXT NOT NULL,
        description TEXT,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_model_aliases_target ON model_aliases (target);
    `);
  },
};
