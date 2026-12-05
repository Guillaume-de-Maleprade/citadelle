//! The watches on the tabs' repos (spec §23.1, `docs/spec/tabs.md`): one
//! recursive OS watch per folder of each repo's watch set, kept while its tab
//! is open, shown or in the background. Events are classified by
//! the git module and sent to the frontend as `repo-changed` in small batches,
//! unless the fingerprint gate finds the repo as its last refresh left it
//! (#167); the debounce, the holds and the refresh table live in the
//! frontend (§23.2).

use std::collections::BTreeMap;
use std::sync::Mutex;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};

use citadelle_git::Repo;
use citadelle_git::watch::{RepoChanges, WatchSet};
use notify::event::EventKind;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::baseline::{Baselines, Gate};
use crate::trace::{self, Seen};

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

/// The watches on the tabs' repos, by working tree root.
#[derive(Default)]
pub struct RepoWatch(Mutex<BTreeMap<String, RecommendedWatcher>>);

impl RepoWatch {
    /// Watches `repo`, unless it is watched already. A folder that can't be
    /// watched is skipped: focus and F5 still refresh (§23.6).
    pub fn add(&self, app: &AppHandle, repo: &Repo) {
        let mut watches = self.0.lock().unwrap();
        if watches.contains_key(&repo.root) {
            return;
        }
        let set = WatchSet::new(repo);
        let (send, receive) = mpsc::channel();
        let Ok(mut watcher) = notify::recommended_watcher(send) else {
            return;
        };
        for folder in set.folders() {
            let _ = watcher.watch(&folder, RecursiveMode::Recursive);
        }
        let baselines = app.state::<Baselines>().inner().clone();
        let app = app.clone();
        let watched = repo.clone();
        thread::spawn(move || forward(&app, &watched, &baselines, &set, &receive));
        watches.insert(repo.root.clone(), watcher);
    }

    /// Stops watching the repo at `root`: its tab closed.
    pub fn remove(&self, root: &str) {
        // Dropping the watcher closes its channel and ends its thread.
        self.0.lock().unwrap().remove(root);
    }
}

/// Tells the window the refs of the repo at `root` changed, so it reads its
/// history again: a repo opening's first page used provisional start tips
/// and the exact ones differ.
pub fn emit_history_stale(app: &AppHandle, root: &str) {
    let batch = RepoChanged {
        root: root.to_owned(),
        changes: RepoChanges {
            refs: true,
            ..RepoChanges::default()
        },
    };
    let _ = app.emit(CHANGED_EVENT, batch);
}

/// Classifies events into batches and emits each batch that changes a view
/// and gets past the fingerprint gate, until the watcher is dropped.
fn forward(
    app: &AppHandle,
    repo: &Repo,
    baselines: &Baselines,
    set: &WatchSet,
    receive: &Receiver<notify::Result<Event>>,
) {
    let root = repo.root.as_str();
    let tracing = trace::enabled();
    let mut seen = Vec::new();
    while let Ok(first) = receive.recv() {
        let mut changes = RepoChanges::default();
        // Only the refresh trace keeps the paths: nothing is collected when it is off.
        let mut trace = tracing.then_some(&mut seen);
        // The first change of a batch drops a baseline still being taken.
        let mut told = false;
        let mut tell = |changes: &RepoChanges| {
            if !told && !changes.is_empty() {
                baselines.changed(root);
                told = true;
            }
        };
        add(&mut changes, set, first, trace.as_deref_mut());
        tell(&changes);
        let start = Instant::now();
        loop {
            let left = BATCH_CAP.saturating_sub(start.elapsed());
            match receive.recv_timeout(BATCH_QUIET.min(left)) {
                Ok(next) => {
                    add(&mut changes, set, next, trace.as_deref_mut());
                    tell(&changes);
                }
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
            if left.is_zero() {
                break;
            }
        }
        if tracing {
            trace::trace_watcher_batch(root, &seen, &changes);
            seen.clear();
        }
        if changes.is_empty() {
            continue;
        }
        match baselines.gate(repo, &changes) {
            Gate::Skip(reason) => trace::trace_gate_verdict(root, true, reason),
            Gate::Emit(reason) => {
                trace::trace_gate_verdict(root, false, reason);
                let batch = RepoChanged {
                    root: root.to_owned(),
                    changes,
                };
                let _ = app.emit(CHANGED_EVENT, batch);
            }
        }
    }
}

/// Adds one event to the batch; `seen`, when the refresh trace is on, keeps
/// what each event was classified as.
fn add(
    changes: &mut RepoChanges,
    set: &WatchSet,
    event: notify::Result<Event>,
    mut seen: Option<&mut Vec<Seen>>,
) {
    match event {
        // An overflow or watch error: refresh everything (§23.6).
        Err(_) => {
            changes.overflow = true;
            seen.into_iter().for_each(|seen| seen.push(Seen::Overflow));
        }
        Ok(event) if event.need_rescan() => {
            changes.overflow = true;
            seen.into_iter().for_each(|seen| seen.push(Seen::Overflow));
        }
        // Reads (ours included) change nothing.
        Ok(Event {
            kind: EventKind::Access(_),
            ..
        }) => {}
        Ok(event) => {
            for path in &event.paths {
                let change = set.classify(path);
                if let Some(change) = change {
                    changes.add(change);
                }
                if let Some(seen) = seen.as_deref_mut() {
                    seen.push(Seen::Path(path.clone(), change));
                }
            }
        }
    }
}
