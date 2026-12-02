//! The tab row's commands (`docs/spec/tabs.md`): watching each tab's repo,
//! closing the shown repo, and saving the row to app state.

use citadelle_git::Repo;
use tauri::{AppHandle, State};

use crate::baseline::Baselines;
use crate::config::Config;
use crate::watcher::RepoWatch;
use crate::{OpenRepo, blocking, state_path};

/// Locates the repo holding `path` for a tab and watches it, without
/// showing it: a background tab is only marked as changed (`docs/spec/tabs.md`).
#[tauri::command]
pub async fn watch_repo(
    path: String,
    app: AppHandle,
    watch: State<'_, RepoWatch>,
    baselines: State<'_, Baselines>,
) -> Result<Repo, String> {
    // The repo as the tab first finds it: only a change from there marks it.
    let baselines = baselines.inner().clone();
    let repo = blocking(move || {
        let repo = Repo::open(path.as_ref()).map_err(|error| error.to_string())?;
        baselines.record(&repo);
        Ok(repo)
    })
    .await?;
    watch.add(&app, &repo);
    Ok(repo)
}

/// Stops watching the repo at `root`: its tab closed.
#[tauri::command]
pub fn unwatch_repo(root: String, watch: State<'_, RepoWatch>) {
    watch.remove(&root);
}

/// The shown tab has no repo (an empty or missing tab): no repo is open and
/// no repo file applies. The tabs' watches stay.
#[tauri::command]
pub async fn close_repo(
    app: AppHandle,
    open: State<'_, OpenRepo>,
    config: State<'_, Config>,
) -> Result<(), String> {
    *open.0.lock().unwrap() = None;
    let config = config.inner().clone();
    blocking(move || {
        config.close_repo(&app);
        Ok(())
    })
    .await
}

/// The tabs saved in app state (`docs/spec/tabs.md`).
#[tauri::command]
pub async fn load_tabs() -> Result<citadelle_core::SavedTabs, String> {
    blocking(|| Ok(citadelle_core::load_tabs(&state_path()))).await
}

/// Saves the tabs to app state.
#[tauri::command]
pub async fn save_tabs(tabs: citadelle_core::SavedTabs) -> Result<(), String> {
    blocking(move || {
        citadelle_core::save_tabs(&state_path(), &tabs).map_err(|error| error.to_string())
    })
    .await
}
