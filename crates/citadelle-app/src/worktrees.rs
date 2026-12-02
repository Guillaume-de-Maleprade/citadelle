//! The Worktrees section's writes (#173). Each runs on the shown tab's repo
//! through the write queue, like the branch tree's own writes.

use citadelle_git::{NewWorktree, Removal};
use tauri::State;

use crate::{OpenRepo, Writes};

/// `git worktree add`, from Check out in new worktree… and Create worktree….
#[tauri::command]
pub async fn add_worktree(
    worktree: NewWorktree,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes
        .run(&open, move |repo| repo.add_worktree(&worktree))
        .await
}

/// `git worktree remove`; without `force`, one with changes is left and says so.
#[tauri::command]
pub async fn remove_worktree(
    path: String,
    force: bool,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<Removal, String> {
    writes
        .run(&open, move |repo| repo.remove_worktree(&path, force))
        .await
}

/// `git worktree prune`, a missing worktree's Prune.
#[tauri::command]
pub async fn prune_worktrees(
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes.run(&open, |repo| repo.prune_worktrees()).await
}

/// `git worktree unlock`, a locked worktree's Unlock.
#[tauri::command]
pub async fn unlock_worktree(
    path: String,
    open: State<'_, OpenRepo>,
    writes: State<'_, Writes>,
) -> Result<(), String> {
    writes
        .run(&open, move |repo| repo.unlock_worktree(&path))
        .await
}
