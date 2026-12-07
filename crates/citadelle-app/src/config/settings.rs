//! Settings writes to the user file (spec §27). A user file that fails to
//! load is never written over; the watcher reloads the result.

use std::path::PathBuf;

use citadelle_core::SettingsEntry;

use super::Config;

impl Config {
    /// Saves the keys `entry` sets to the user file (spec §27). A user file
    /// that fails to load is never written over. The watcher reloads the result.
    pub fn save_settings(&self, entry: SettingsEntry) -> Result<(), String> {
        citadelle_core::save_settings(&self.settings_path()?, entry)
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
