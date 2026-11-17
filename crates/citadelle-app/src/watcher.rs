//! The open repo's watch (spec §23.1): one recursive OS watch per folder of
//! the watch set, a fresh set on every repo switch. Events are classified by
//! the git module and sent to the frontend as `repo-changed` in small batches;
//! the debounce, the holds and the refresh table live in the frontend (§23.2).

use std::sync::Mutex;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};

use citadelle_git::Repo;
use citadelle_git::watch::{RepoChanges, WatchSet};
use notify::event::EventKind;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

/// The frontend listens for this event.
const CHANGED_EVENT: &str = "repo-changed";
/// Events this close together go out as one batch, so a burst of thousands of
/// file events doesn't become thousands of IPC messages. Far below the
/// frontend's 300 ms debounce.
const BATCH_QUIET: Duration = Duration::from_millis(50);
const BATCH_CAP: Duration = Duration::from_millis(250);

/// One batch of changes in the repo at `root`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RepoChanged {
    root: String,
    changes: RepoChanges,
}

/// The watch on the open repo; replaced on every repo switch.
#[derive(Default)]
pub struct RepoWatch(Mutex<Option<RecommendedWatcher>>);

impl RepoWatch {
    /// Drops the old repo's watch and watches `repo`. A folder that can't be
    /// watched is skipped: focus and F5 still refresh (§23.6).
    pub fn switch(&self, app: &AppHandle, repo: &Repo) {
        let mut current = self.0.lock().unwrap();
        // Dropping the old watcher closes its channel and ends its thread.
        *current = None;
        let set = WatchSet::new(repo);
        let (send, receive) = mpsc::channel();
        let Ok(mut watcher) = notify::recommended_watcher(send) else {
            return;
        };
        for folder in set.folders() {
            let _ = watcher.watch(&folder, RecursiveMode::Recursive);
        }
        let app = app.clone();
        let root = repo.root.clone();
        thread::spawn(move || forward(&app, &root, &set, &receive));
        *current = Some(watcher);
    }
}

/// Classifies events into batches and emits each batch that changes a view,
/// until the watcher is dropped.
fn forward(app: &AppHandle, root: &str, set: &WatchSet, receive: &Receiver<notify::Result<Event>>) {
    while let Ok(first) = receive.recv() {
        let mut changes = RepoChanges::default();
        add(&mut changes, set, first);
        let start = Instant::now();
        loop {
            let left = BATCH_CAP.saturating_sub(start.elapsed());
            match receive.recv_timeout(BATCH_QUIET.min(left)) {
                Ok(next) => add(&mut changes, set, next),
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
            if left.is_zero() {
                break;
            }
        }
        if !changes.is_empty() {
            let batch = RepoChanged {
                root: root.to_owned(),
                changes,
            };
            let _ = app.emit(CHANGED_EVENT, batch);
        }
    }
}

fn add(changes: &mut RepoChanges, set: &WatchSet, event: notify::Result<Event>) {
    match event {
        // An overflow or watch error: refresh everything (§23.6).
        Err(_) => changes.overflow = true,
        Ok(event) if event.need_rescan() => changes.overflow = true,
        // Reads (ours included) change nothing.
        Ok(Event {
            kind: EventKind::Access(_),
            ..
        }) => {}
        Ok(event) => {
            for path in &event.paths {
                if let Some(change) = set.classify(path) {
                    changes.add(change);
                }
            }
        }
    }
}
