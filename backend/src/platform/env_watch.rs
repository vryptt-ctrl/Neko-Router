//! `.env` watcher.
//!
//! Matches `src/index.ts`: when the file changes, wait for a 300 ms quiet
//! period and then ask the server to shut down gracefully (the supervisor or
//! container restarts it with the new configuration).
//!
//! A plain polling thread is used instead of the `notify` crate to keep the
//! dependency tree (and build time) light.

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

const POLL_INTERVAL: Duration = Duration::from_millis(100);
const DEBOUNCE: Duration = Duration::from_millis(300);

/// Modification time plus length, so rewrites are detected even on
/// filesystems with coarse timestamp resolution.
type Signature = (Option<SystemTime>, u64);

fn signature(path: &Path) -> Signature {
    match std::fs::metadata(path) {
        Ok(metadata) => (metadata.modified().ok(), metadata.len()),
        Err(_) => (None, 0),
    }
}

/// Spawns the watcher thread. `on_change` runs once, after the debounce
/// window, when `.env` changes. Nothing is spawned when the file is absent,
/// matching the Bun implementation.
pub fn spawn_env_watcher(path: impl Into<PathBuf>, on_change: impl FnOnce() + Send + 'static) {
    let path = path.into();
    if !path.exists() {
        return;
    }

    std::thread::spawn(move || {
        let mut seen = signature(&path);
        loop {
            std::thread::sleep(POLL_INTERVAL);
            let current = signature(&path);
            if current == seen {
                continue;
            }

            // Editors often write in several steps: keep extending the window
            // until the file has been quiet for a full debounce period.
            seen = current;
            loop {
                std::thread::sleep(DEBOUNCE);
                let settled = signature(&path);
                if settled == seen {
                    break;
                }
                seen = settled;
            }

            on_change();
            return;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn fires_once_after_change_settles() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(".env");
        std::fs::write(&path, "A=1\n").unwrap();

        let (tx, rx) = mpsc::channel();
        spawn_env_watcher(path.clone(), move || {
            let _ = tx.send(());
        });

        std::thread::sleep(Duration::from_millis(250));
        std::fs::write(&path, "A=2\nB=3\n").unwrap();

        rx.recv_timeout(Duration::from_secs(5))
            .expect("watcher should fire after a change");
        assert!(
            rx.recv_timeout(Duration::from_millis(500)).is_err(),
            "watcher must fire only once"
        );
    }
}
