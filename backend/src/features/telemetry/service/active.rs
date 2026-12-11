//! In-flight request registry, ported from
//! `src/services/telemetry/active-requests.ts`.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use parking_lot::Mutex;

const MAX_INACTIVITY_MS: i64 = 20_000;
const MAX_TOTAL_LIFETIME_MS: i64 = 180_000;
const RECENT_ACTIVITY_MS: i64 = 1_500;

#[derive(Debug, Clone)]
pub struct ActiveRequest {
    pub id: String,
    pub client_key_id: Option<String>,
    pub upstream_key_id: Option<String>,
    pub provider: String,
    pub model: String,
    pub started_at: i64,
    pub last_activity_at: i64,
}

#[derive(Default)]
pub struct ActiveRequests {
    requests: Mutex<HashMap<String, ActiveRequest>>,
    recent_activity: Mutex<HashMap<String, i64>>,
}

impl ActiveRequests {
    fn insert(&self, request: ActiveRequest) {
        let now = crate::platform::util::now_ms();
        let upstream_id = request.upstream_key_id.clone();
        self.requests.lock().insert(
            request.id.clone(),
            ActiveRequest {
                last_activity_at: now,
                ..request
            },
        );
        if let Some(upstream_id) = upstream_id {
            self.recent_activity.lock().insert(upstream_id, now);
        }
    }

    fn touch(&self, id: &str) {
        let now = crate::platform::util::now_ms();
        let mut requests = self.requests.lock();
        if let Some(request) = requests.get_mut(id) {
            request.last_activity_at = now;
            if let Some(upstream_id) = &request.upstream_key_id {
                self.recent_activity.lock().insert(upstream_id.clone(), now);
            }
        }
    }

    fn set_upstream(&self, id: &str, upstream_key_id: Option<String>) {
        let now = crate::platform::util::now_ms();
        let mut requests = self.requests.lock();
        if let Some(request) = requests.get_mut(id) {
            if let Some(previous) = request.upstream_key_id.take() {
                if Some(&previous) != upstream_key_id.as_ref() {
                    self.recent_activity.lock().remove(&previous);
                }
            }
            request.upstream_key_id = upstream_key_id.clone();
            if let Some(next) = upstream_key_id {
                self.recent_activity.lock().insert(next, now);
            }
        }
    }

    fn finish(&self, id: &str) {
        let removed = self.requests.lock().remove(id);
        if let Some(request) = removed {
            if let Some(upstream_id) = request.upstream_key_id {
                self.recent_activity
                    .lock()
                    .insert(upstream_id, crate::platform::util::now_ms());
            }
        }
    }

    pub fn register(&self, request: ActiveRequest) -> ActiveRequestGuard<'_> {
        let id = request.id.clone();
        self.insert(request);
        ActiveRequestGuard { registry: self, id }
    }

    pub fn register_owned(self: &Arc<Self>, request: ActiveRequest) -> OwnedActiveRequest {
        let id = request.id.clone();
        self.insert(request);
        OwnedActiveRequest {
            registry: self.clone(),
            id,
        }
    }

    /// Prunes stale requests and returns upstream ids active right now.
    pub fn active_upstream_ids(&self) -> Vec<String> {
        let now = crate::platform::util::now_ms();
        let mut active_ids = HashSet::new();

        {
            let mut requests = self.requests.lock();
            requests.retain(|_, request| {
                let last_active = request.last_activity_at.max(request.started_at);
                let inactive = now - last_active > MAX_INACTIVITY_MS;
                let exceeded = now - request.started_at > MAX_TOTAL_LIFETIME_MS;
                if inactive || exceeded {
                    return false;
                }
                if let Some(upstream_id) = &request.upstream_key_id {
                    active_ids.insert(upstream_id.clone());
                }
                true
            });
        }

        {
            let mut recent = self.recent_activity.lock();
            recent.retain(|upstream_id, time| {
                if now - *time < RECENT_ACTIVITY_MS {
                    active_ids.insert(upstream_id.clone());
                    true
                } else {
                    false
                }
            });
        }

        active_ids.into_iter().collect()
    }

    pub fn active_count(&self) -> usize {
        self.requests.lock().len()
    }
}

pub struct ActiveRequestGuard<'a> {
    registry: &'a ActiveRequests,
    id: String,
}

impl ActiveRequestGuard<'_> {
    pub fn touch(&self) {
        self.registry.touch(&self.id);
    }
}

impl Drop for ActiveRequestGuard<'_> {
    fn drop(&mut self) {
        self.registry.finish(&self.id);
    }
}

pub struct OwnedActiveRequest {
    registry: Arc<ActiveRequests>,
    id: String,
}

impl OwnedActiveRequest {
    pub fn touch(&self) {
        self.registry.touch(&self.id);
    }

    pub fn set_upstream(&self, upstream_key_id: Option<String>) {
        self.registry.set_upstream(&self.id, upstream_key_id);
    }
}

impl Drop for OwnedActiveRequest {
    fn drop(&mut self) {
        self.registry.finish(&self.id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(id: &str) -> ActiveRequest {
        ActiveRequest {
            id: id.to_string(),
            client_key_id: None,
            upstream_key_id: Some("up_1".to_string()),
            provider: "openai".to_string(),
            model: "gpt-4o".to_string(),
            started_at: crate::platform::util::now_ms(),
            last_activity_at: 0,
        }
    }

    #[test]
    fn owned_registration_and_drop() {
        let registry = Arc::new(ActiveRequests::default());
        {
            let guard = registry.register_owned(request("req_1"));
            assert_eq!(registry.active_count(), 1);
            assert_eq!(registry.active_upstream_ids(), vec!["up_1".to_string()]);
            guard.touch();
            guard.set_upstream(Some("up_2".to_string()));
        }
        assert_eq!(registry.active_count(), 0);
    }

    #[test]
    fn stale_requests_are_pruned() {
        let registry = ActiveRequests::default();
        let mut stale = request("req_stale");
        stale.started_at = crate::platform::util::now_ms() - MAX_TOTAL_LIFETIME_MS - 1;
        // No upstream: the recent-activity grace window does not apply.
        stale.upstream_key_id = None;
        registry.insert(stale);
        assert!(registry.active_upstream_ids().is_empty());
        assert_eq!(registry.active_count(), 0);
    }
}
