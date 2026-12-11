//! Schema migrations.
//!
//! IDs are identical to the TypeScript migrations in `src/db/migrations` so an
//! existing `router.db` never re-applies a migration it already ran. Each
//! migration is applied exactly once, inside its own transaction, and recorded
//! in `schema_migrations`.

use sqlx::{Acquire, Sqlite, SqlitePool, Transaction};

use crate::error::AppError;
use crate::util::now_ms;

struct Migration {
    id: &'static str,
    kind: MigrationKind,
}

enum MigrationKind {
    /// SQL text that may contain several statements.
    Sql(&'static str),
    /// Add columns that older databases are missing (002-legacy-columns).
    LegacyColumns,
}

const MIGRATIONS: &[Migration] = &[
    Migration {
        id: "001-baseline",
        kind: MigrationKind::Sql(BASELINE),
    },
    Migration {
        id: "002-legacy-columns",
        kind: MigrationKind::LegacyColumns,
    },
    Migration {
        id: "003-indexes",
        kind: MigrationKind::Sql(INDEXES),
    },
    Migration {
        id: "004-model-aliases",
        kind: MigrationKind::Sql(MODEL_ALIASES),
    },
    Migration {
        id: "005-model-context-overrides",
        kind: MigrationKind::Sql(MODEL_CONTEXT_OVERRIDES),
    },
];

pub async fn run(pool: &SqlitePool) -> Result<u32, AppError> {
    let mut conn = pool.acquire().await?;

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            id TEXT PRIMARY KEY,
            applied_at INTEGER NOT NULL
        )",
    )
    .execute(&mut *conn)
    .await?;

    let applied: Vec<String> = sqlx::query_scalar("SELECT id FROM schema_migrations")
        .fetch_all(&mut *conn)
        .await?;

    let mut count = 0u32;
    for migration in MIGRATIONS {
        if applied.iter().any(|id| id == migration.id) {
            continue;
        }

        let mut tx = conn.begin().await?;
        match migration.kind {
            MigrationKind::Sql(sql) => {
                sqlx::raw_sql(sql).execute(&mut *tx).await?;
            }
            MigrationKind::LegacyColumns => apply_legacy_columns(&mut tx).await?,
        }
        sqlx::query("INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)")
            .bind(migration.id)
            .bind(now_ms())
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        count += 1;
    }

    Ok(count)
}

async fn has_column(
    tx: &mut Transaction<'_, Sqlite>,
    table: &str,
    column: &str,
) -> Result<bool, AppError> {
    let sql = format!("SELECT name FROM pragma_table_info('{table}')");
    let columns: Vec<String> = sqlx::query_scalar(&sql).fetch_all(&mut **tx).await?;
    Ok(columns.iter().any(|name| name == column))
}

async fn add_column_if_missing(
    tx: &mut Transaction<'_, Sqlite>,
    table: &str,
    column: &str,
    definition: &str,
) -> Result<(), AppError> {
    if has_column(tx, table, column).await? {
        return Ok(());
    }
    sqlx::raw_sql(&format!("ALTER TABLE \"{table}\" ADD COLUMN {definition};"))
        .execute(&mut **tx)
        .await?;
    Ok(())
}

async fn apply_legacy_columns(tx: &mut Transaction<'_, Sqlite>) -> Result<(), AppError> {
    add_column_if_missing(tx, "client_keys", "api_key_id", "api_key_id TEXT").await?;
    add_column_if_missing(tx, "client_keys", "token_limit", "token_limit INTEGER").await?;
    add_column_if_missing(
        tx,
        "client_keys",
        "used_tokens",
        "used_tokens INTEGER NOT NULL DEFAULT 0",
    )
    .await?;
    add_column_if_missing(
        tx,
        "client_keys",
        "allowed_providers",
        "allowed_providers TEXT NOT NULL DEFAULT '[]'",
    )
    .await?;
    add_column_if_missing(
        tx,
        "client_keys",
        "round_robin_providers",
        "round_robin_providers INTEGER NOT NULL DEFAULT 1",
    )
    .await?;
    add_column_if_missing(
        tx,
        "client_keys",
        "is_follow_upstream",
        "is_follow_upstream INTEGER NOT NULL DEFAULT 0",
    )
    .await?;

    add_column_if_missing(tx, "upstream_keys", "api_keys", "api_keys TEXT").await?;
    add_column_if_missing(tx, "upstream_keys", "models", "models TEXT").await?;
    add_column_if_missing(
        tx,
        "upstream_keys",
        "round_robin",
        "round_robin INTEGER NOT NULL DEFAULT 1",
    )
    .await?;
    add_column_if_missing(tx, "upstream_keys", "prefix", "prefix TEXT").await?;
    add_column_if_missing(
        tx,
        "upstream_keys",
        "follow_upstream",
        "follow_upstream INTEGER NOT NULL DEFAULT 0",
    )
    .await?;

    add_column_if_missing(
        tx,
        "telemetry_logs",
        "cached_tokens",
        "cached_tokens INTEGER NOT NULL DEFAULT 0",
    )
    .await?;

    Ok(())
}

const BASELINE: &str = r#"
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  is_active INTEGER NOT NULL DEFAULT 1,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'admin',
  created_by TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_by TEXT,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key TEXT NOT NULL UNIQUE,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE TABLE IF NOT EXISTS client_keys (
  id TEXT PRIMARY KEY,
  api_key_id TEXT,
  name TEXT NOT NULL,
  key TEXT NOT NULL UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 1,
  rate_limit INTEGER,
  token_limit INTEGER,
  used_tokens INTEGER NOT NULL DEFAULT 0,
  allowed_providers TEXT NOT NULL DEFAULT '[]',
  round_robin_providers INTEGER NOT NULL DEFAULT 1,
  is_follow_upstream INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE TABLE IF NOT EXISTS upstream_keys (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  name TEXT NOT NULL,
  prefix TEXT,
  api_key TEXT NOT NULL,
  api_keys TEXT,
  models TEXT,
  base_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  round_robin INTEGER NOT NULL DEFAULT 1,
  weight INTEGER NOT NULL DEFAULT 1,
  follow_upstream INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS telemetry_logs (
  id TEXT PRIMARY KEY,
  client_key_id TEXT,
  client_key_name TEXT,
  upstream_key_id TEXT,
  provider TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  status_code INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  is_streaming INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_stats (
  id TEXT PRIMARY KEY,
  client_key_id TEXT,
  client_key_name TEXT,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  success_requests INTEGER NOT NULL DEFAULT 0,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  total_duration_ms INTEGER NOT NULL DEFAULT 0,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tool_logs (
  id TEXT PRIMARY KEY,
  client_key_id TEXT,
  client_key_name TEXT,
  tool_type TEXT NOT NULL,
  provider TEXT,
  query TEXT,
  url TEXT,
  status_code INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  result_count INTEGER NOT NULL DEFAULT 0,
  content_length INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS response_cache (
  hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  response_json TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
"#;

const INDEXES: &str = r#"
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
"#;

const MODEL_ALIASES: &str = r#"
CREATE TABLE IF NOT EXISTS model_aliases (
  alias TEXT PRIMARY KEY,
  target TEXT NOT NULL,
  description TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_model_aliases_target ON model_aliases (target);
"#;

const MODEL_CONTEXT_OVERRIDES: &str = r#"
CREATE TABLE IF NOT EXISTS model_context_overrides (
  pattern TEXT PRIMARY KEY,
  context_window INTEGER NOT NULL,
  max_output_tokens INTEGER,
  updated_at INTEGER NOT NULL
);
"#;
