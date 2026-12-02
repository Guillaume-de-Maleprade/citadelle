//! Settings writes to the user file (spec §27). A user file that fails to
//! load is never written over; the watcher reloads the result.

use std::path::PathBuf;

use citadelle_core::{GraphGlow, GraphWidth, Theme, TimeFormat};

use super::Config;

impl Config {
    pub fn save_ai_actions(&self, enabled: bool) -> Result<(), String> {
        citadelle_core::save_ai_actions(&self.settings_path()?, enabled)
            .map_err(|error| error.to_string())
    }

    /// Saves `theme` to the user file (spec §27). A user file that fails to
    /// load is never written over. The watcher reloads the result.
    pub fn save_theme(&self, theme: Theme) -> Result<(), String> {
        citadelle_core::save_theme(&self.settings_path()?, theme).map_err(|error| error.to_string())
    }

    /// Saves `time_format` to the user file (spec §27), as `save_theme` does.
    pub fn save_time_format(&self, format: TimeFormat) -> Result<(), String> {
        citadelle_core::save_time_format(&self.settings_path()?, format)
            .map_err(|error| error.to_string())
    }

    /// Saves `graph` to the user file (spec §27), as `save_theme` does.
    pub fn save_graph(&self, enabled: bool) -> Result<(), String> {
        citadelle_core::save_graph(&self.settings_path()?, enabled)
            .map_err(|error| error.to_string())
    }

    /// Saves `graph_width` to the user file (spec §27), as `save_theme` does.
    pub fn save_graph_width(&self, width: GraphWidth) -> Result<(), String> {
        citadelle_core::save_graph_width(&self.settings_path()?, width)
            .map_err(|error| error.to_string())
    }

    /// Saves `graph_glow` to the user file (spec §27), as `save_theme` does.
    pub fn save_graph_glow(&self, glow: GraphGlow) -> Result<(), String> {
        citadelle_core::save_graph_glow(&self.settings_path()?, glow)
            .map_err(|error| error.to_string())
    }

    /// Saves `collapse_merges` to the user file (spec §27), as `save_theme` does.
    pub fn save_collapse_merges(&self, enabled: bool) -> Result<(), String> {
        citadelle_core::save_collapse_merges(&self.settings_path()?, enabled)
            .map_err(|error| error.to_string())
    }

    /// Saves `branch_tree_per_repo` to the user file (spec §27), as `save_theme` does.
    pub fn save_branch_tree_per_repo(&self, enabled: bool) -> Result<(), String> {
        citadelle_core::save_branch_tree_per_repo(&self.settings_path()?, enabled)
            .map_err(|error| error.to_string())
    }

    /// Saves `group_worktree_tabs` to the user file (spec §27), as `save_theme` does.
    pub fn save_group_worktree_tabs(&self, enabled: bool) -> Result<(), String> {
        citadelle_core::save_group_worktree_tabs(&self.settings_path()?, enabled)
            .map_err(|error| error.to_string())
    }

    /// The user file a settings write goes to, refused while it fails to load.
    fn settings_path(&self) -> Result<PathBuf, String> {
        let inner = self.inner.lock().unwrap();
        if let Some(error) = inner.set.user_error() {
            return Err(format!(
                "Settings not saved: the user file has an error.\n{error}"
            ));
        }
        Ok(inner.user_path.clone())
    }
}
