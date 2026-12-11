use neko_router::config::Config;
use neko_router::db::{self, Databases};
use tempfile::tempdir;

fn test_config(dir: &tempfile::TempDir) -> Config {
    let mut config = Config::from_env();
    config.db_path = dir.path().join("router.db").to_string_lossy().into_owned();
    config.jwt_secret = String::new();
    config
}

#[actix_web::test]
async fn migrations_apply_once_and_create_expected_schema() {
    let dir = tempdir().unwrap();
    let config = test_config(&dir);
    let databases = Databases::connect(&config).await.unwrap();

    assert_eq!(db::migrations::run(&databases.write).await.unwrap(), 5);
    assert_eq!(db::migrations::run(&databases.write).await.unwrap(), 0);

    let tables: Vec<String> =
        sqlx::query_scalar("SELECT name FROM sqlite_master WHERE type = 'table'")
            .fetch_all(&databases.read)
            .await
            .unwrap();

    for expected in [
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
        "model_context_overrides",
        "schema_migrations",
    ] {
        assert!(
            tables.iter().any(|table| table == expected),
            "missing table {expected}"
        );
    }

    let indexes: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'",
    )
    .fetch_all(&databases.read)
    .await
    .unwrap();
    assert_eq!(indexes.len(), 15, "unexpected indexes: {indexes:?}");

    let applied: Vec<String> = sqlx::query_scalar("SELECT id FROM schema_migrations ORDER BY id")
        .fetch_all(&databases.read)
        .await
        .unwrap();
    assert_eq!(
        applied,
        vec![
            "001-baseline",
            "002-legacy-columns",
            "003-indexes",
            "004-model-aliases",
            "005-model-context-overrides"
        ]
    );
}

#[actix_web::test]
async fn jwt_secret_is_generated_and_persisted() {
    let dir = tempdir().unwrap();
    let config = test_config(&dir);

    let first = Databases::initialize(&config).await.unwrap();
    let secret = db::jwt_secret(&first.read).await.unwrap();
    assert!(secret.len() >= 32);
    assert!(db::is_strong_jwt_secret(&secret));

    // A second boot must reuse the stored secret.
    let second = Databases::initialize(&config).await.unwrap();
    assert_eq!(db::jwt_secret(&second.read).await.unwrap(), secret);
}

#[actix_web::test]
async fn weak_env_jwt_secret_is_replaced() {
    let dir = tempdir().unwrap();
    let mut config = test_config(&dir);
    config.jwt_secret = "change-me-please-this-is-long-enough".to_string();

    let databases = Databases::initialize(&config).await.unwrap();
    let secret = db::jwt_secret(&databases.read).await.unwrap();
    assert_ne!(secret, config.jwt_secret);
    assert!(db::is_strong_jwt_secret(&secret));
}
