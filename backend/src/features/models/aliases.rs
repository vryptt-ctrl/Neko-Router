//! Public model aliases, ported from `src/services/model-aliases.ts`.
//!
//! Aliases never chain (the target must be a real model), but resolution still
//! guards against cycles defensively.

use std::collections::HashSet;

use serde::Serialize;

use crate::error::AppError;
use crate::features::models::aliases_repo as repo;
use crate::features::providers::repo as upstream_repo;
use crate::features::providers::service::parse_upstream_models;
use crate::platform::db::models::ModelAlias;
use crate::platform::db::Databases;
use crate::platform::util::now_ms;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AliasView {
    pub alias: String,
    pub target: String,
    pub description: Option<String>,
    pub enabled: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

impl From<&ModelAlias> for AliasView {
    fn from(row: &ModelAlias) -> Self {
        Self {
            alias: row.alias.clone(),
            target: row.target.clone(),
            description: row.description.clone(),
            enabled: row.enabled,
            created_at: row.created_at,
            updated_at: row.updated_at,
        }
    }
}

pub enum AliasWrite {
    Success(AliasView),
    NotFound,
    Invalid(String),
}

pub fn normalize(value: &str) -> String {
    value.trim().to_lowercase()
}

fn valid_alias(alias: &str) -> bool {
    let bytes = alias.as_bytes();
    if bytes.len() < 2 || bytes.len() > 64 {
        return false;
    }
    if !bytes[0].is_ascii_lowercase() && !bytes[0].is_ascii_digit() {
        return false;
    }
    bytes[1..].iter().all(|byte| {
        byte.is_ascii_lowercase() || byte.is_ascii_digit() || matches!(byte, b'.' | b'_' | b'-')
    })
}

fn collect_name(names: &mut HashSet<String>, value: &str) {
    let clean = normalize(value);
    if clean.is_empty() {
        return;
    }
    names.insert(clean.clone());
    if let Some((_, rest)) = clean.split_once('/') {
        names.insert(rest.to_string());
    }
}

pub async fn collect_known_model_names(databases: &Databases) -> Result<HashSet<String>, AppError> {
    let mut names = HashSet::new();

    for row in upstream_repo::list_active(&databases.read).await? {
        if let Some(prefix) = &row.prefix {
            collect_name(&mut names, prefix);
        }
        for model in parse_upstream_models(row.models.as_deref()) {
            if let Some(id) = model.get("id").and_then(|value| value.as_str()) {
                collect_name(&mut names, id);
                if let Some(prefix) = &row.prefix {
                    collect_name(&mut names, &format!("{prefix}/{id}"));
                }
            }
        }
    }

    for row in repo::list_aliases(&databases.read).await? {
        collect_name(&mut names, &row.alias);
    }

    Ok(names)
}

pub async fn validate(
    databases: &Databases,
    alias: &str,
    target: &str,
    ignore_alias: Option<&str>,
) -> Result<Option<String>, AppError> {
    let clean_alias = normalize(alias);
    let clean_target = normalize(target);

    if clean_alias.is_empty() {
        return Ok(Some("Alias is required".to_string()));
    }
    if !valid_alias(&clean_alias) {
        return Ok(Some(
            "Alias must be 2-64 characters: lowercase letters, numbers, dots, dashes or underscores"
                .to_string(),
        ));
    }
    if clean_target.is_empty() {
        return Ok(Some("Target model is required".to_string()));
    }
    if clean_alias == clean_target {
        return Ok(Some("Alias and target must differ".to_string()));
    }

    let all_aliases = repo::list_aliases(&databases.read).await?;
    let other_aliases: HashSet<String> = all_aliases
        .iter()
        .filter(|row| Some(row.alias.as_str()) != ignore_alias)
        .map(|row| row.alias.to_lowercase())
        .collect();
    if other_aliases.contains(&clean_target) {
        return Ok(Some(
            "Target must be a real model id, not another alias".to_string(),
        ));
    }

    let ignored = ignore_alias.map(normalize).unwrap_or_default();
    if clean_alias != ignored
        && collect_known_model_names(databases)
            .await?
            .contains(&clean_alias)
    {
        return Ok(Some(format!(
            "Alias \"{clean_alias}\" collides with an existing model or alias name"
        )));
    }

    Ok(None)
}

pub struct UpsertInput {
    pub alias: String,
    pub target: String,
    pub description: Option<Option<String>>,
    pub enabled: Option<bool>,
}

pub async fn upsert(databases: &Databases, input: UpsertInput) -> Result<AliasWrite, AppError> {
    let alias = normalize(&input.alias);
    let target = input.target.trim().to_string();
    let existing = repo::find(&databases.read, &alias).await?;

    if let Some(error) = validate(
        databases,
        &alias,
        &target,
        existing.as_ref().map(|row| row.alias.as_str()),
    )
    .await?
    {
        return Ok(AliasWrite::Invalid(error));
    }

    let now = now_ms();
    if let Some(existing) = existing {
        let description = match input.description {
            Some(value) => value,
            None => existing.description.clone(),
        };
        let enabled = input
            .enabled
            .map(|value| if value { 1 } else { 0 })
            .unwrap_or(existing.enabled);

        repo::update_alias(
            &databases.write,
            &alias,
            Some(&target),
            Some(description.as_deref()),
            Some(enabled),
        )
        .await?;
    } else {
        let row = ModelAlias {
            alias: alias.clone(),
            target,
            description: input.description.flatten(),
            enabled: if input.enabled == Some(false) { 0 } else { 1 },
            created_at: now,
            updated_at: now,
        };
        repo::insert_alias(&databases.write, &row).await?;
    }

    let row = repo::find(&databases.read, &alias)
        .await?
        .ok_or_else(|| AppError::internal("Alias disappeared after write"))?;
    Ok(AliasWrite::Success(AliasView::from(&row)))
}

pub struct UpdateInput {
    pub target: Option<String>,
    pub description: Option<Option<String>>,
    pub enabled: Option<bool>,
}

pub async fn update(
    databases: &Databases,
    alias: &str,
    input: UpdateInput,
) -> Result<AliasWrite, AppError> {
    let Some(current) = repo::find(&databases.read, &normalize(alias)).await? else {
        return Ok(AliasWrite::NotFound);
    };

    if let Some(target) = &input.target {
        if let Some(error) =
            validate(databases, &current.alias, target, Some(&current.alias)).await?
        {
            return Ok(AliasWrite::Invalid(error));
        }
    }

    repo::update_alias(
        &databases.write,
        &current.alias,
        input.target.as_deref(),
        input.description.as_ref().map(|value| value.as_deref()),
        input.enabled.map(|value| if value { 1 } else { 0 }),
    )
    .await?;

    let row = repo::find(&databases.read, &current.alias)
        .await?
        .ok_or_else(|| AppError::internal("Alias disappeared after update"))?;
    Ok(AliasWrite::Success(AliasView::from(&row)))
}

pub async fn delete(databases: &Databases, alias: &str) -> Result<bool, AppError> {
    Ok(repo::delete_alias(&databases.write, &normalize(alias)).await?)
}

/// Translates an alias to its target (max 5 hops). Unknown or disabled names
/// pass through unchanged.
pub async fn resolve_model_alias(pool: &sqlx::SqlitePool, name: &str) -> Result<String, AppError> {
    let mut current = name.trim().to_string();
    if current.is_empty() {
        return Ok(current);
    }

    let rows = repo::list_enabled(pool).await?;
    if rows.is_empty() {
        return Ok(current);
    }
    let map: std::collections::HashMap<String, String> = rows
        .into_iter()
        .map(|row| (row.alias.to_lowercase(), row.target))
        .collect();

    let mut seen = std::collections::HashSet::new();
    for _ in 0..5 {
        let key = current.to_lowercase();
        if !seen.insert(key.clone()) {
            break;
        }
        let Some(next) = map.get(&key) else {
            break;
        };
        current = next.clone();
    }

    Ok(current)
}
