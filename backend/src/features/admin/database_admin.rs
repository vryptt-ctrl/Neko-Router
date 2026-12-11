//! Database backup/export and import, ported from `src/routes/admin.ts`.
//!
//! Import validates the uploaded SQLite file, backs up the current database,
//! then synchronizes every common table inside one `BEGIN IMMEDIATE`
//! transaction on the single writer connection.

use std::collections::HashSet;
use std::path::Path;

use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::{Row, SqliteConnection};

use crate::error::AppError;
use crate::platform::db::Databases;

#[derive(Debug)]
pub enum ImportError {
    Invalid(String),
    Failed(String),
}

impl ImportError {
    pub fn message(&self) -> &str {
        match self {
            ImportError::Invalid(message) | ImportError::Failed(message) => message,
        }
    }
}

fn safe_ident(value: &str) -> bool {
    let bytes = value.as_bytes();
    !bytes.is_empty()
        && (bytes[0].is_ascii_alphabetic() || bytes[0] == b'_')
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || *byte == b'_')
}

/// Flushes the WAL into the main file and returns the raw database bytes.
pub async fn export_database(dbs: &Databases, db_path: &str) -> Result<Vec<u8>, AppError> {
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(&dbs.write)
        .await?;
    Ok(tokio::fs::read(db_path).await?)
}

async fn table_columns(
    conn: &mut SqliteConnection,
    schema: &str,
    table: &str,
) -> Result<Vec<String>, sqlx::Error> {
    // Both identifiers are validated by the caller (schema is a constant,
    // table comes from sqlite_master and must match SAFE_IDENT).
    let sql = format!("PRAGMA {schema}.table_info(\"{table}\")");
    let rows = sqlx::query(&sql).fetch_all(&mut *conn).await?;
    Ok(rows
        .iter()
        .filter_map(|row| row.try_get::<String, _>("name").ok())
        .filter(|name| safe_ident(name))
        .collect())
}

async fn validate_uploaded(path: &Path) -> Result<(), ImportError> {
    let options = SqliteConnectOptions::new().filename(path).read_only(true);
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(options)
        .await
        .map_err(|error| ImportError::Failed(error.to_string()))?;

    let result = async {
        let integrity: String = sqlx::query_scalar("PRAGMA integrity_check")
            .fetch_one(&pool)
            .await
            .map_err(|error| ImportError::Failed(error.to_string()))?;
        if integrity != "ok" {
            return Err(ImportError::Invalid(format!(
                "Database integrity check failed: {integrity}"
            )));
        }

        let tables: Vec<String> =
            sqlx::query_scalar("SELECT name FROM sqlite_master WHERE type='table'")
                .fetch_all(&pool)
                .await
                .map_err(|error| ImportError::Failed(error.to_string()))?;
        let names: HashSet<&str> = tables.iter().map(String::as_str).collect();

        let required = ["settings", "client_keys", "upstream_keys", "telemetry_logs"];
        let missing: Vec<&str> = required
            .into_iter()
            .filter(|table| !names.contains(table))
            .collect();
        if !missing.is_empty() {
            return Err(ImportError::Invalid(format!(
                "Schema integrity failure: Missing required tables: {}",
                missing.join(", ")
            )));
        }
        Ok(())
    }
    .await;

    pool.close().await;
    result
}

pub async fn import_database(
    dbs: &Databases,
    db_path: &str,
    data: &[u8],
) -> Result<(), ImportError> {
    if data.len() < 100 {
        return Err(ImportError::Invalid(
            "File too small to be a valid SQLite database".to_string(),
        ));
    }
    if !data.starts_with(b"SQLite format 3") {
        return Err(ImportError::Invalid(
            "Invalid SQLite file header".to_string(),
        ));
    }

    let temp_path = Path::new(db_path)
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join(format!(
            "temp_import_{}.sqlite",
            &uuid::Uuid::new_v4().simple().to_string()[..8]
        ));

    tokio::fs::write(&temp_path, data)
        .await
        .map_err(|error| ImportError::Failed(error.to_string()))?;

    let result = import_from_temp(dbs, db_path, &temp_path).await;
    let _ = tokio::fs::remove_file(&temp_path).await;
    result
}

async fn import_from_temp(
    dbs: &Databases,
    db_path: &str,
    temp_path: &Path,
) -> Result<(), ImportError> {
    validate_uploaded(temp_path).await?;

    // Backup current database; VACUUM INTO is preferred, file copy is a fallback.
    let backup_path = format!("{db_path}.bak");
    let _ = std::fs::remove_file(&backup_path);
    let vacuum = sqlx::query("VACUUM INTO ?")
        .bind(&backup_path)
        .execute(&dbs.write)
        .await;
    if vacuum.is_err() {
        let _ = std::fs::copy(db_path, &backup_path);
    }

    let mut conn = dbs
        .write
        .acquire()
        .await
        .map_err(|error| ImportError::Failed(error.to_string()))?;

    let normalized = temp_path.to_string_lossy().replace('\\', "/");
    sqlx::query("ATTACH DATABASE ? AS imported_db")
        .bind(&normalized)
        .execute(&mut *conn)
        .await
        .map_err(|error| ImportError::Failed(error.to_string()))?;

    let synced = async {
        sqlx::query("PRAGMA foreign_keys = OFF")
            .execute(&mut *conn)
            .await?;
        sqlx::query("BEGIN IMMEDIATE").execute(&mut *conn).await?;

        let outcome: Result<bool, sqlx::Error> = async {
            let imported_tables: Vec<String> = sqlx::query_scalar(
                "SELECT name FROM imported_db.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
            )
            .fetch_all(&mut *conn)
            .await?;
            let main_tables: Vec<String> = sqlx::query_scalar(
                "SELECT name FROM main.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
            )
            .fetch_all(&mut *conn)
            .await?;
            let imported_has_usage_stats = imported_tables.iter().any(|t| t == "usage_stats");

            for table in imported_tables {
                if !safe_ident(&table) || !main_tables.contains(&table) {
                    continue;
                }
                let main_columns = table_columns(&mut conn, "main", &table).await?;
                let imported_columns = table_columns(&mut conn, "imported_db", &table).await?;
                let common: Vec<String> = main_columns
                    .into_iter()
                    .filter(|column| imported_columns.contains(column))
                    .collect();
                if common.is_empty() {
                    continue;
                }

                let column_list = common
                    .iter()
                    .map(|column| format!("\"{column}\""))
                    .collect::<Vec<_>>()
                    .join(", ");
                sqlx::query(&format!("DELETE FROM main.\"{table}\""))
                    .execute(&mut *conn)
                    .await?;
                sqlx::query(&format!(
                    "INSERT INTO main.\"{table}\" ({column_list}) SELECT {column_list} FROM imported_db.\"{table}\""
                ))
                .execute(&mut *conn)
                .await?;
            }
            Ok(imported_has_usage_stats)
        }
        .await;

        match outcome {
            Ok(imported_has_usage_stats) => {
                sqlx::query("COMMIT").execute(&mut *conn).await?;
                sqlx::query("PRAGMA foreign_keys = ON")
                    .execute(&mut *conn)
                    .await?;
                Ok(imported_has_usage_stats)
            }
            Err(error) => {
                let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
                let _ = sqlx::query("PRAGMA foreign_keys = ON")
                    .execute(&mut *conn)
                    .await;
                Err(error)
            }
        }
    }
    .await;

    let detach = sqlx::query("DETACH DATABASE imported_db")
        .execute(&mut *conn)
        .await;
    drop(conn);

    let imported_has_usage_stats =
        synced.map_err(|error| ImportError::Failed(error.to_string()))?;
    detach.map_err(|error| ImportError::Failed(error.to_string()))?;

    // Reconcile schema and flush the imported data.
    crate::platform::db::migrations::run(&dbs.write)
        .await
        .map_err(|error| ImportError::Failed(error.message))?;

    // Old backups may predate `usage_stats`: rebuild it from raw logs.
    // Otherwise keep the aggregates that came with the import.
    if imported_has_usage_stats {
        let _ =
            crate::features::telemetry::service::retention::mark_usage_stats_backfilled(&dbs.write)
                .await;
    } else {
        let _ =
            crate::features::telemetry::service::retention::backfill_usage_stats(&dbs.write, true)
                .await;
    }
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(&dbs.write)
        .await
        .map_err(|error| ImportError::Failed(error.to_string()))?;

    Ok(())
}
