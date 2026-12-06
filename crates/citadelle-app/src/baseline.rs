//! The fingerprint gate (#167): each repo's fingerprint as of its last
//! refresh, held here so the watcher can skip batches that change nothing a
//! view shows (gitignored churn, an outside `git status` rewriting the index)
//! and window focus can skip its refresh (spec §23.6).

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use citadelle_git::Repo;
use citadelle_git::watch::RepoChanges;
use tauri::State;

use crate::{OpenRepo, blocking};

/// The baselines by working tree root.
#[derive(Default, Clone)]
pub struct Baselines(Arc<Mutex<Inner>>);

#[derive(Default)]
struct Inner {
    /// Each repo's baseline fingerprint.
    prints: HashMap<String, String>,
    /// Bumped per repo on each baseline taken and each watched change, so a
    /// fingerprint taken in the background knows whether it is still current.
    stamps: HashMap<String, u64>,
    /// The repos whose baseline was taken in the background and has seen
    /// no watched change since.
    background: std::collections::HashSet<String>,
}

impl Inner {
    fn stamp(&self, root: &str) -> u64 {
        self.stamps.get(root).copied().unwrap_or(0)
    }

    fn bump(&mut self, root: &str) {
        *self.stamps.entry(root.to_owned()).or_default() += 1;
    }

    fn set(&mut self, root: &str, print: Option<String>) {
        match print {
            Some(print) => self.prints.insert(root.to_owned(), print),
            None => self.prints.remove(root),
        };
    }
}

/// The gate's verdict on a watcher batch, with its reason for the trace.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Gate {
    Emit(&'static str),
    Skip(&'static str),
}

impl Baselines {
    /// A refresh of `repo` is about to read its views (whatever triggered
    /// it: watcher, focus, F5, a run's end, opening it): takes its
    /// fingerprint as the new baseline. Taken before the reads, so a change
    /// landing during them still differs. A failed fingerprint clears it.
    pub fn record(&self, repo: &Repo) {
        let print = repo.fingerprint().ok();
        let mut inner = self.0.lock().unwrap();
        inner.bump(&repo.root);
        inner.background.remove(&repo.root);
        inner.set(&repo.root, print);
    }

    /// Like [`Baselines::record`], but the fingerprint is taken in the
    /// background, so opening a repo does not wait for its two git calls
    /// (#167): the views' first reads run meanwhile. Until it lands the repo
    /// has no baseline, so every batch goes through. A change the watcher
    /// sees meanwhile, or another baseline taken, drops it: the views may
    /// have read the repo before that change, so the next batch must refresh.
    pub fn record_in_background(&self, repo: Repo) -> std::thread::JoinHandle<()> {
        let stamp = {
            let mut inner = self.0.lock().unwrap();
            inner.prints.remove(&repo.root);
            inner.stamp(&repo.root)
        };
        let baselines = self.clone();
        std::thread::spawn(move || {
            let print = repo.fingerprint().ok();
            let mut inner = baselines.0.lock().unwrap();
            if inner.stamp(&repo.root) == stamp {
                inner.background.insert(repo.root.clone());
                inner.set(&repo.root, print);
            }
        })
    }

    /// The watcher saw a change in the repo at `root`. A baseline taken in
    /// the background, being taken or landed, is dropped: the views may have
    /// read the repo before the change while the baseline includes it (the
    /// watcher reports it late), and the batch must then reach the window.
    pub fn changed(&self, root: &str) {
        let mut inner = self.0.lock().unwrap();
        inner.bump(root);
        if inner.background.remove(root) {
            inner.prints.remove(root);
        }
    }

    /// Whether `repo`'s fingerprint is its baseline: a refresh would read
    /// the same views. `false` without a baseline or when git fails.
    pub fn unchanged(&self, repo: &Repo) -> bool {
        self.compare(repo) == Gate::Skip("fingerprint unchanged")
    }

    /// Whether a watcher batch goes to the frontend. An overflow always
    /// does (spec §23.6); otherwise only when the fingerprint moved off the
    /// baseline. The watcher never moves the baseline: only a refresh does.
    pub fn gate(&self, repo: &Repo, changes: &RepoChanges) -> Gate {
        if changes.overflow {
            return Gate::Emit("overflow");
        }
        self.compare(repo)
    }

    fn compare(&self, repo: &Repo) -> Gate {
        let Some(baseline) = self.0.lock().unwrap().prints.get(&repo.root).cloned() else {
            return Gate::Emit("no baseline");
        };
        match repo.fingerprint() {
            Ok(print) if print == baseline => Gate::Skip("fingerprint unchanged"),
            Ok(_) => Gate::Emit("fingerprint changed"),
            Err(_) => Gate::Emit("fingerprint failed"),
        }
    }
}

/// A refresh of the open repo is about to read its views, whatever
/// triggered it: its fingerprint becomes the gate's baseline (#167).
#[tauri::command]
pub async fn repo_refreshing(
    open: State<'_, OpenRepo>,
    baselines: State<'_, Baselines>,
) -> Result<(), String> {
    let repo = open.get()?;
    let baselines = baselines.inner().clone();
    blocking(move || {
        baselines.record(&repo);
        Ok(())
    })
    .await
}

/// Whether the open repo is as its last refresh read it (spec §23.6):
/// window focus skips its refresh when it is.
#[tauri::command]
pub async fn repo_unchanged(
    open: State<'_, OpenRepo>,
    baselines: State<'_, Baselines>,
) -> Result<bool, String> {
    let repo = open.get()?;
    let baselines = baselines.inner().clone();
    blocking(move || Ok(baselines.unchanged(&repo))).await
}

#[cfg(test)]
mod tests;
