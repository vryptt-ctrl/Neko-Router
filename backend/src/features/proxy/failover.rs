//! Upstream failover policy, ported from `src/services/failover.ts`.

use rand::seq::SliceRandom;

use crate::features::providers::service::UpstreamKeyEntry;

pub const FAILOVER_MAX_ATTEMPTS: usize = 5;
pub const FAILOVER_MAX_PROVIDERS: usize = 3;

/// Deterministic client errors are not retried because rotating keys would
/// produce the same failure while wasting attempts.
pub fn is_retryable_status(status: u16) -> bool {
    matches!(
        status,
        401 | 402
            | 403
            | 408
            | 409
            | 425
            | 429
            | 500
            | 502
            | 503
            | 504
            | 520
            | 521
            | 522
            | 523
            | 524
            | 529
    )
}

/// Ordered keys to attempt: the round-robin primary first, then the remaining
/// active keys shuffled, capped at `max_attempts`.
pub fn build_failover_key_candidates(
    primary_key: &str,
    entries: &[UpstreamKeyEntry],
    max_attempts: usize,
) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut unique = Vec::new();
    for entry in entries {
        let value = entry.key.trim();
        if !value.is_empty() && seen.insert(value.to_string()) {
            unique.push(value.to_string());
        }
    }

    let primary = primary_key.trim();
    if unique.is_empty() {
        return vec![primary.to_string()];
    }
    if unique.len() == 1 {
        return unique;
    }

    let mut candidates = Vec::new();
    if !primary.is_empty() {
        candidates.push(primary.to_string());
    }

    let mut others: Vec<String> = unique.into_iter().filter(|key| key != primary).collect();
    others.shuffle(&mut rand::rng());

    for key in others {
        if candidates.len() >= max_attempts {
            break;
        }
        candidates.push(key);
    }

    candidates.truncate(max_attempts);
    candidates
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(key: &str) -> UpstreamKeyEntry {
        UpstreamKeyEntry {
            id: key.to_string(),
            name: key.to_string(),
            key: key.to_string(),
            is_active: true,
            created_at: None,
            refresh_token: None,
            expires_at: None,
        }
    }

    #[test]
    fn retryable_statuses_match_typescript_set() {
        for status in [
            401, 402, 403, 408, 409, 425, 429, 500, 502, 503, 504, 520, 529,
        ] {
            assert!(is_retryable_status(status), "{status}");
        }
        for status in [400, 404, 413, 422, 200, 201] {
            assert!(!is_retryable_status(status), "{status}");
        }
    }

    #[test]
    fn primary_comes_first_and_list_is_capped() {
        let entries: Vec<_> = ["a", "b", "c", "d", "e", "f", "g"]
            .into_iter()
            .map(entry)
            .collect();
        let candidates = build_failover_key_candidates("c", &entries, 5);
        assert_eq!(candidates.len(), 5);
        assert_eq!(candidates[0], "c");
        let unique: std::collections::HashSet<_> = candidates.iter().collect();
        assert_eq!(unique.len(), 5);
    }

    #[test]
    fn deduplicates_and_handles_empty_entries() {
        let entries = vec![entry("a"), entry("a"), entry("b")];
        let candidates = build_failover_key_candidates("a", &entries, 5);
        assert_eq!(candidates[0], "a");
        assert_eq!(candidates.len(), 2);
        assert_eq!(build_failover_key_candidates("x", &[], 5), vec!["x"]);
    }
}
