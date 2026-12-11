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
