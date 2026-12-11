use neko_router::config::Config;
use neko_router::features::admin::database_admin::{self, ImportError};
use neko_router::platform::db::Databases;

fn config_for(dir: &tempfile::TempDir) -> Config {
    let mut config = Config::from_env();
    config.db_path = dir.path().join("router.db").to_string_lossy().into_owned();
    config.jwt_secret = String::new();
    config
}

#[actix_web::test]
async fn export_import_roundtrip_replaces_tables() {
    let dir_a = tempfile::tempdir().unwrap();
    let dir_b = tempfile::tempdir().unwrap();
    let config_a = config_for(&dir_a);
    let config_b = config_for(&dir_b);
    let db_a = Databases::initialize(&config_a).await.unwrap();
    let db_b = Databases::initialize(&config_b).await.unwrap();

    sqlx::query("INSERT INTO settings (key, value, updated_at) VALUES ('marker', 'from-a', 1)")
        .execute(&db_a.write)
        .await
        .unwrap();
    sqlx::query("INSERT INTO settings (key, value, updated_at) VALUES ('marker', 'from-b', 2)")
        .execute(&db_b.write)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO users (id, username, password_hash, role, is_active, token_version, created_at, last_login_at)
         VALUES ('usr_b', 'b', 'hash', 'admin', 1, 0, 1, NULL)",
    )
    .execute(&db_b.write)
    .await
    .unwrap();

    let exported = database_admin::export_database(&db_a, &config_a.db_path)
        .await
        .unwrap();
    assert!(exported.starts_with(b"SQLite format 3"));

    let imported = database_admin::export_database(&db_b, &config_b.db_path)
        .await
        .unwrap();
    database_admin::import_database(&db_a, &config_a.db_path, &imported)
        .await
        .unwrap();

    let marker: String = sqlx::query_scalar("SELECT value FROM settings WHERE key = 'marker'")
        .fetch_one(&db_a.read)
        .await
        .unwrap();
    assert_eq!(marker, "from-b");

    let user_count: i64 = sqlx::query_scalar("SELECT count(*) FROM users WHERE id = 'usr_b'")
        .fetch_one(&db_a.read)
        .await
        .unwrap();
    assert_eq!(user_count, 1);
}

#[actix_web::test]
async fn import_rejects_invalid_files() {
    let dir = tempfile::tempdir().unwrap();
    let config = config_for(&dir);
    let databases = Databases::initialize(&config).await.unwrap();

    let small = database_admin::import_database(&databases, &config.db_path, &[0u8; 10]).await;
    assert!(matches!(small, Err(ImportError::Invalid(_))));

    let not_sqlite =
        database_admin::import_database(&databases, &config.db_path, &[0u8; 200]).await;
    assert!(matches!(not_sqlite, Err(ImportError::Invalid(_))));
}
