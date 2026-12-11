//! Per-model context-limit overrides.
//!
//! Patterns are matched case-insensitively: the exact model id wins, then the
//! longest prefix that ends on a separator (`gpt-4o` matches `gpt-4o-mini`).

use crate::db::models::ModelContextOverride;
use crate::db::repo::model_context as repo;
use crate::db::Databases;
use crate::error::AppError;
use crate::services::model_limits::{
    sanitize_context_window, sanitize_output_tokens, MAX_CONTEXT_WINDOW, MIN_CONTEXT_WINDOW,
};

pub struct UpsertInput {
    pub pattern: String,
    pub context_window: i64,
    pub max_output_tokens: Option<i64>,
}

pub enum WriteOutcome {
    Success(ModelContextOverride),
    Invalid(String),
    NotFound,
}

pub fn normalize_pattern(raw: &str) -> Result<String, String> {
    let pattern = raw.trim().to_lowercase();
    if pattern.is_empty() {
        return Err("pattern is required".to_string());
    }
    if pattern.chars().count() > 120 {
        return Err("pattern must be at most 120 characters".to_string());
    }
    if !pattern.chars().all(|character| {
        character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.' | '/' | ':' | '@')
    }) {
        return Err(
            "pattern may only contain letters, digits, '-', '_', '.', '/', ':' and '@'".to_string(),
        );
    }
    Ok(pattern)
}

pub async fn list(db: &Databases) -> Result<Vec<ModelContextOverride>, AppError> {
    Ok(repo::list(&db.read).await?)
}

pub async fn upsert(db: &Databases, input: UpsertInput) -> Result<WriteOutcome, AppError> {
    let pattern = match normalize_pattern(&input.pattern) {
        Ok(pattern) => pattern,
        Err(error) => return Ok(WriteOutcome::Invalid(error)),
    };
    let Some(context_window) = sanitize_context_window(input.context_window) else {
        return Ok(WriteOutcome::Invalid(format!(
            "contextWindow must be between {MIN_CONTEXT_WINDOW} and {MAX_CONTEXT_WINDOW}"
        )));
    };
    let max_output_tokens = match input.max_output_tokens {
        Some(value) => match sanitize_output_tokens(value) {
            Some(value) => Some(value),
            None => {
                return Ok(WriteOutcome::Invalid(
                    "maxOutputTokens must be a positive integer".to_string(),
                ))
            }
        },
        None => None,
    };

    repo::upsert(
        &db.write,
        &pattern,
        context_window,
        max_output_tokens,
        crate::util::now_ms(),
    )
    .await?;

    Ok(match repo::find(&db.read, &pattern).await? {
        Some(row) => WriteOutcome::Success(row),
        None => WriteOutcome::NotFound,
    })
}

pub async fn delete(db: &Databases, pattern: &str) -> Result<bool, AppError> {
    let pattern = normalize_pattern(pattern).map_err(AppError::bad_request)?;
    Ok(repo::delete(&db.write, &pattern).await?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Config;
    use tempfile::tempdir;

    fn test_config(dir: &tempfile::TempDir) -> Config {
        let mut config = Config::from_env();
        config.db_path = dir.path().join("router.db").to_string_lossy().into_owned();
        config.jwt_secret = String::new();
        config
    }

    #[test]
    fn patterns_are_normalized_and_validated() {
        assert_eq!(
            normalize_pattern("  OpenAI/GPT-4o ").unwrap(),
            "openai/gpt-4o"
        );
        assert!(normalize_pattern("").is_err());
        assert!(normalize_pattern("bad pattern").is_err());
        assert!(normalize_pattern("wild*card").is_err());
        assert!(normalize_pattern(&"a".repeat(121)).is_err());
    }

    #[actix_web::test]
    async fn upsert_list_and_delete_roundtrip() {
        let dir = tempdir().unwrap();
        let db = Databases::initialize(&test_config(&dir)).await.unwrap();

        let outcome = upsert(
            &db,
            UpsertInput {
                pattern: "GPT-4o".to_string(),
                context_window: 64_000,
                max_output_tokens: Some(8_192),
            },
        )
        .await
        .unwrap();
        let WriteOutcome::Success(row) = outcome else {
            panic!("expected success");
        };
        assert_eq!(row.pattern, "gpt-4o");
        assert_eq!(row.context_window, 64_000);
        assert_eq!(row.max_output_tokens, Some(8_192));

        assert_eq!(list(&db).await.unwrap().len(), 1);

        let outcome = upsert(
            &db,
            UpsertInput {
                pattern: "gpt-4o".to_string(),
                context_window: 10,
                max_output_tokens: None,
            },
        )
        .await
        .unwrap();
        assert!(matches!(outcome, WriteOutcome::Invalid(_)));

        assert!(delete(&db, "GPT-4O").await.unwrap());
        assert!(!delete(&db, "gpt-4o").await.unwrap());
        assert!(list(&db).await.unwrap().is_empty());
    }
}
