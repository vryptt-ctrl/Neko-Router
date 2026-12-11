//! In-memory sliding-window limiter for login/setup/register attempts.
//! Ported from the maps in `src/services/auth.ts`.

use std::collections::HashMap;

use parking_lot::Mutex;

#[derive(Default)]
pub struct LoginRateLimiter {
    attempts: Mutex<HashMap<String, Vec<i64>>>,
}

impl LoginRateLimiter {
    pub fn is_limited(&self, key: &str, max_attempts: usize, window_ms: i64) -> bool {
        let now = crate::platform::util::now_ms();
        let mut attempts = self.attempts.lock();
        let recent: Vec<i64> = attempts
            .get(key)
            .map(|times| {
                times
                    .iter()
                    .copied()
                    .filter(|time| *time > now - window_ms)
                    .collect()
            })
            .unwrap_or_default();

        // Drop the entry once the window is empty so the map cannot grow from
        // one-off keys.
        if recent.is_empty() {
            attempts.remove(key);
        } else {
            attempts.insert(key.to_string(), recent.clone());
        }

        recent.len() >= max_attempts
    }

    pub fn record(&self, key: &str) {
        self.attempts
            .lock()
            .entry(key.to_string())
            .or_default()
            .push(crate::platform::util::now_ms());
    }

    pub fn clear(&self, key: &str) {
        self.attempts.lock().remove(key);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limits_after_max_attempts() {
        let limiter = LoginRateLimiter::default();
        let key = "ip:1.2.3.4";
        for _ in 0..3 {
            assert!(!limiter.is_limited(key, 3, 60_000));
            limiter.record(key);
        }
        assert!(limiter.is_limited(key, 3, 60_000));
        limiter.clear(key);
        assert!(!limiter.is_limited(key, 3, 60_000));
    }
}
