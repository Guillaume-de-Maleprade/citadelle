//! The `[settings]` write (spec §27): it saves to the user file; the watcher
//! brings the change back.

use citadelle_core::SettingsEntry;
use tauri::State;

use crate::blocking;
use crate::config::Config;

/// Saves the keys `settings` sets to `[settings]` (spec §27); the watcher
/// brings the change back.
#[tauri::command]
pub async fn set_settings(
    settings: SettingsEntry,
    config: State<'_, Config>,
) -> Result<(), String> {
    let config = config.inner().clone();
    blocking(move || config.save_settings(settings)).await
}
