//! SQLite access.
//!
//! Two pools share one database file: a read pool for query traffic and a
//! single-connection write pool. Long-lived writes (telemetry) will be funnelled
//! through a writer task so the proxy hot path never blocks on SQLite.

pub mod migrations;
pub mod models;
pub mod repo;

use std::path::Path;
use std::time::Duration;

use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::SqlitePool;

use crate::config::Config;
use crate::error::AppError;

#[derive(Debug, Clone)]
pub struct Databases {
    pub read: SqlitePool,
    pub write: SqlitePool,
}

impl Databases {
    pub async fn connect(config: &Config) -> Result<Self, AppError> {
        let path = Path::new(&config.db_path);
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }

        let base = SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .foreign_keys(true)
            .busy_timeout(Duration::from_secs(5));

        let read = SqlitePoolOptions::new()
            .max_connections(8)
            .acquire_timeout(Duration::from_secs(10))
            .connect_with(base.clone())
            .await?;

        let write = SqlitePoolOptions::new()
            .max_connections(1)
            .acquire_timeout(Duration::from_secs(10))
            .connect_with(base)
            .await?;

        Ok(Self { read, write })
    }

    /// Boots the schema and everything the app expects to exist on startup.
    pub async fn initialize(config: &Config) -> Result<Self, AppError> {
        let db = Self::connect(config).await?;
        migrations::run(&db.write).await?;
        ensure_jwt_secret(&db.write, &config.jwt_secret).await?;

        // Legacy single-PIN auth is removed. Purge leftovers so old
        // installations are routed to the owner setup screen.
        sqlx::query(
            "DELETE FROM settings WHERE key IN ('auth_pin_hash', 'is_default_pin', 'auth_password_hash')",
        )
        .execute(&db.write)
        .await?;

        Ok(db)
    }

    pub async fn close(&self) {
        self.read.close().await;
        self.write.close().await;
    }
}

const WEAK_JWT_MARKERS: [&str; 2] = ["change-me", "neko-router-default-secret"];

pub fn is_strong_jwt_secret(value: &str) -> bool {
    let value = value.trim();
    if value.len() < 32 {
        return false;
    }
    let lower = value.to_lowercase();
    !WEAK_JWT_MARKERS.iter().any(|marker| lower.contains(marker))
}

fn generate_jwt_secret() -> String {
    use rand::RngCore;
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

async fn ensure_jwt_secret(pool: &SqlitePool, env_secret: &str) -> Result<(), AppError> {
    let existing: Option<String> =
        sqlx::query_scalar("SELECT value FROM settings WHERE key = 'jwt_secret'")
            .fetch_optional(pool)
            .await?;

    match existing {
        None => {
            let secret = if is_strong_jwt_secret(env_secret) {
                env_secret.trim().to_string()
            } else {
                generate_jwt_secret()
            };
            sqlx::query(
                "INSERT INTO settings (key, value, updated_at) VALUES ('jwt_secret', ?, ?)",
            )
            .bind(secret)
            .bind(crate::platform::util::now_ms())
            .execute(pool)
            .await?;
        }
        Some(value) if !is_strong_jwt_secret(&value) => {
            // Replace weak/known placeholder secrets (e.g. copied .env.example).
            sqlx::query("UPDATE settings SET value = ?, updated_at = ? WHERE key = 'jwt_secret'")
                .bind(generate_jwt_secret())
                .bind(crate::platform::util::now_ms())
                .execute(pool)
                .await?;
        }
        Some(_) => {}
    }
    Ok(())
}

/// Reads the persisted JWT secret. It is always created at startup, so this is
/// only allowed to fail if the settings row was removed at runtime.
pub async fn jwt_secret(pool: &SqlitePool) -> Result<String, AppError> {
    sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = 'jwt_secret'")
        .fetch_one(pool)
        .await
        .map_err(|_| AppError::internal("JWT secret is not initialized"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn weak_secret_detection_matches_typescript_rules() {
        assert!(!is_strong_jwt_secret("short"));
        assert!(!is_strong_jwt_secret(
            "change-me-please-this-is-long-enough"
        ));
        assert!(!is_strong_jwt_secret(
            &"a".repeat(40).replace('a', "neko-router-default-secret")
        ));
        assert!(is_strong_jwt_secret(&"a".repeat(32)));
    }
}
