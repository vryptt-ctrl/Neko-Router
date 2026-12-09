import type { Database } from "bun:sqlite";
import type { Migration } from "../migrate";

// Created after 002-legacy-columns so indexes may safely reference columns
// that older databases only gain during that migration.
export const migration003Indexes: Migration = {
  id: "003-indexes",
  up: (db: Database) => {
    db.run(`
      CREATE INDEX IF NOT EXISTS idx_telemetry_created_at ON telemetry_logs (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_telemetry_model_created ON telemetry_logs (model, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_telemetry_client_key ON telemetry_logs (client_key_id);
      CREATE INDEX IF NOT EXISTS idx_telemetry_provider ON telemetry_logs (provider);
      CREATE INDEX IF NOT EXISTS idx_usage_stats_client_key ON usage_stats (client_key_id);
      CREATE INDEX IF NOT EXISTS idx_usage_stats_model ON usage_stats (model);
      CREATE INDEX IF NOT EXISTS idx_tool_logs_created_at ON tool_logs (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_tool_logs_type ON tool_logs (tool_type);
      CREATE INDEX IF NOT EXISTS idx_tool_logs_client_key ON tool_logs (client_key_id);
      CREATE INDEX IF NOT EXISTS idx_client_keys_key ON client_keys (key);
      CREATE INDEX IF NOT EXISTS idx_client_keys_api_key_id ON client_keys (api_key_id);
      CREATE INDEX IF NOT EXISTS idx_api_keys_key ON api_keys (key);
      CREATE INDEX IF NOT EXISTS idx_upstream_keys_provider ON upstream_keys (provider);
      CREATE INDEX IF NOT EXISTS idx_response_cache_expires ON response_cache (expires_at);
    `);
  },
};
