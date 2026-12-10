//! Key string generation, ported from `src/routes/keys/helpers.ts` and
//! `src/routes/api-keys.ts`.

use std::collections::HashSet;

use rand::Rng;
use sqlx::SqlitePool;

fn to_base36(mut value: u8) -> String {
    if value == 0 {
        return "0".to_string();
    }
    let mut digits = Vec::new();
    while value > 0 {
        digits.push(char::from_digit((value % 36) as u32, 36).unwrap_or('0'));
        value /= 36;
    }
    digits.into_iter().rev().collect()
}

/// Mirrors `Array.from(randomBytes).map(b => b.toString(36)).join("").slice(0, n)`.
fn random_base36(length: usize) -> String {
    let mut rng = rand::rng();
    let mut joined = String::new();
    while joined.len() < length {
        let byte: u8 = rng.random();
        joined.push_str(&to_base36(byte));
    }
    joined.chars().take(length).collect()
}

pub fn generate_key_string(custom: Option<&str>) -> String {
    if let Some(custom) = custom.map(str::trim).filter(|value| !value.is_empty()) {
        if custom.starts_with("sk-neko-") {
            return custom.to_string();
        }
        if let Some(rest) = custom.strip_prefix("sk-") {
            return format!("sk-neko-{rest}");
        }
        return format!("sk-neko-{custom}");
    }
    format!("sk-neko-{}", random_base36(28))
}

pub fn generate_api_key_string(custom: Option<&str>) -> String {
    if let Some(custom) = custom.map(str::trim).filter(|value| !value.is_empty()) {
        if custom.starts_with("nr-api-") {
            return custom.to_string();
        }
        return format!("nr-api-{custom}");
    }
    format!("nr-api-{}", random_base36(24))
}

pub async fn get_follow_upstream_ids(pool: &SqlitePool) -> Result<HashSet<String>, sqlx::Error> {
    let ids: Vec<String> =
        sqlx::query_scalar("SELECT id FROM upstream_keys WHERE follow_upstream = 1")
            .fetch_all(pool)
            .await?;
    let mut set: HashSet<String> = ids.into_iter().collect();
    set.insert("up_bandelbanget_follow".to_string());
    set.insert("bb".to_string());
    Ok(set)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_prefixes_are_normalized() {
        assert_eq!(generate_key_string(Some("abc")), "sk-neko-abc");
        assert_eq!(generate_key_string(Some("sk-abc")), "sk-neko-abc");
        assert_eq!(generate_key_string(Some("sk-neko-abc")), "sk-neko-abc");
        assert_eq!(generate_api_key_string(Some("abc")), "nr-api-abc");
        assert_eq!(generate_api_key_string(Some("nr-api-abc")), "nr-api-abc");
    }

    #[test]
    fn generated_keys_have_expected_shape() {
        let key = generate_key_string(None);
        assert!(key.starts_with("sk-neko-"));
        assert_eq!(key.len(), "sk-neko-".len() + 28);

        let key = generate_api_key_string(None);
        assert!(key.starts_with("nr-api-"));
        assert_eq!(key.len(), "nr-api-".len() + 24);
    }
}
