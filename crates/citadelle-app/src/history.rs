//! The history list's reads (spec §14): its pages, the file counts a repo
//! opening fills in after its first page, and the commit-graph that keeps
//! the next opening of a large repo quick.

use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use citadelle_git::{Commit, FileCount, HistoryOrder, HistoryScope, Repo};
use tauri::{AppHandle, State};

use crate::{OpenRepo, blocking, watcher};

/// History pages hold 500 commits (spec §3).
const HISTORY_PAGE_SIZE: usize = 500;

/// A page read slower than this, in a repo without a commit-graph, gets one
/// written: the repo is large enough for it to matter.
const SLOW_PAGE: Duration = Duration::from_millis(300);

/// The repos (by root) a commit-graph was written for, or tried, this
/// session: one try each.
#[derive(Default, Clone)]
pub struct CommitGraphs(Arc<Mutex<HashSet<String>>>);

impl CommitGraphs {
    /// After a page of `repo` took `took`: when that was slow and the repo
    /// has no commit-graph, writes one in the background, as `git gc` would.
    /// Without one, each topological page walks the whole history first
    /// (0.6 s on git.git); with one, it reads only what it shows.
    fn after_page(&self, repo: &Repo, took: Duration) {
        if took < SLOW_PAGE || repo.has_commit_graph() {
            return;
        }
        if !self.0.lock().unwrap().insert(repo.root.clone()) {
            return;
        }
        let repo = repo.clone();
        std::thread::spawn(move || {
            if let Err(error) = repo.write_commit_graph() {
                log::warn!("No commit-graph written for {}: {error}", repo.root);
            }
        });
    }
}

/// One page of the open repo's history in `scope` and `order`, from commit
/// `skip` on. `without_files`: the page comes without its file counts (a
/// repo opening's first page), which [`file_counts`] reads next.
#[tauri::command]
pub async fn history_page(
    scope: HistoryScope,
    order: HistoryOrder,
    skip: usize,
    without_files: Option<bool>,
    app: AppHandle,
    open: State<'_, OpenRepo>,
    graphs: State<'_, CommitGraphs>,
) -> Result<Vec<Commit>, String> {
    let repo = open.get()?;
    let graphs = graphs.inner().clone();
    blocking(move || {
        let start = Instant::now();
        let page = if without_files == Some(true) {
            repo.history_page_without_files(&scope, order, skip, HISTORY_PAGE_SIZE)
                .map(|quick| {
                    if quick.provisional {
                        let shown = quick.commits.iter().map(|c| c.sha.clone()).collect();
                        check_page(app, repo.clone(), scope, order, shown);
                    }
                    quick.commits
                })
        } else {
            repo.history_page(&scope, order, skip, HISTORY_PAGE_SIZE)
        };
        graphs.after_page(&repo, start.elapsed());
        page.map_err(|error| error.to_string())
    })
    .await
}

/// A provisional first page shows already: reads the exact one in the
/// background (keeping a collapsed scope's start tips for the next reads)
/// and, when its rows differ, has the window read its history again.
fn check_page(
    app: AppHandle,
    repo: Repo,
    scope: HistoryScope,
    order: HistoryOrder,
    shown: Vec<String>,
) {
    std::thread::spawn(move || {
        if repo
            .quick_page_differs(&scope, order, HISTORY_PAGE_SIZE, &shown)
            .unwrap_or(false)
        {
            watcher::emit_history_stale(&app, &repo.root);
        }
    });
}

/// The files each of these commits changed, for the rows of a page read
/// without them.
#[tauri::command]
pub async fn file_counts(
    shas: Vec<String>,
    open: State<'_, OpenRepo>,
) -> Result<Vec<FileCount>, String> {
    let repo = open.get()?;
    blocking(move || repo.file_counts(&shas).map_err(|error| error.to_string())).await
}
