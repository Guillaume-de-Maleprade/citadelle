//! Per-repo view state kept in app state: the branch tree, and whether the
//! history shows all branches.

use tauri::State;

use crate::{blocking, config::Config, state_path};

/// `root`'s branch tree state; shown or hidden comes from that repo only
/// with `[settings] branch_tree_per_repo` on (spec §19.1).
#[tauri::command]
pub async fn load_branch_tree_state(
    root: String,
    config: State<'_, Config>,
) -> Result<citadelle_core::BranchTreeState, String> {
    let per_repo = config.view().settings.branch_tree_per_repo;
    blocking(move || {
        Ok(citadelle_core::load_branch_tree_state(
            &state_path(),
            &root,
            per_repo,
        ))
    })
    .await
}

#[tauri::command]
pub async fn save_branch_tree_state(
    root: String,
    value: citadelle_core::BranchTreeState,
) -> Result<(), String> {
    blocking(move || {
        citadelle_core::save_branch_tree_state(&state_path(), &root, &value)
            .map_err(|e| e.to_string())
    })
    .await
}

/// Whether `root`'s history shows all branches (the eye toggle, spec §14).
#[tauri::command]
pub async fn load_all_branches(root: String) -> Result<bool, String> {
    blocking(move || Ok(citadelle_core::load_all_branches(&state_path(), &root))).await
}

#[tauri::command]
pub async fn save_all_branches(root: String, all: bool) -> Result<(), String> {
    blocking(move || {
        citadelle_core::save_all_branches(&state_path(), &root, all).map_err(|e| e.to_string())
    })
    .await
}
