//! The in-app updater (#198): checks this repo's latest GitHub Release for a
//! newer version and installs it once the user agrees.
//!
//! The release's `latest.json` names the version, its notes and the signed
//! installer; `tauri.conf.json` holds the endpoint and the public key that
//! the installer's signature must match. On Windows, installing runs the
//! NSIS installer in passive mode and exits; the installer relaunches the
//! app on the new version.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Runtime, State, Url};
use tauri_plugin_updater::{Update, UpdaterExt};

/// Replaces the endpoint in `tauri.conf.json`, e.g. with a local static
/// server, to test the updater while the repo's release files need a login.
/// Plain `http` also needs `dangerousInsecureTransportProtocol`, which the
/// shipped config never sets.
pub const ENDPOINT_OVERRIDE: &str = "CITADELLE_UPDATE_URL";

/// A newer version, as the update prompt shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AvailableUpdate {
    pub version: String,
    /// The release notes, when the release has any.
    pub notes: Option<String>,
}

/// The update the last check found, kept for Install and restart (and for
/// a retry after a failed install).
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

/// The endpoint an [`ENDPOINT_OVERRIDE`] value names: `None` when it is
/// unset or blank, so the configured one applies.
pub fn endpoint_override(value: Option<&str>) -> Result<Option<Url>, String> {
    let Some(value) = value.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    Url::parse(value)
        .map(Some)
        .map_err(|error| format!("{ENDPOINT_OVERRIDE} is not a URL ({value}): {error}"))
}

/// Checks for a newer version: the startup check and Check for updates.
/// A failure is logged here; the frontend decides whether to show it.
#[tauri::command]
pub async fn check_for_update<R: Runtime>(
    app: AppHandle<R>,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<AvailableUpdate>, String> {
    let found = check(&app).await.inspect_err(|error| {
        log::warn!("Update check failed: {error}");
    })?;
    let available = found.as_ref().map(|update| AvailableUpdate {
        version: update.version.clone(),
        notes: update.body.clone().filter(|notes| !notes.trim().is_empty()),
    });
    match &available {
        Some(update) => log::info!("Update available: {}", update.version),
        None => log::info!("No update available"),
    }
    *pending.0.lock().unwrap() = found;
    Ok(available)
}

async fn check<R: Runtime>(app: &AppHandle<R>) -> Result<Option<Update>, String> {
    let override_url = std::env::var(ENDPOINT_OVERRIDE).ok();
    let mut builder = app.updater_builder();
    if let Some(url) = endpoint_override(override_url.as_deref())? {
        log::info!("Checking for updates at {url} ({ENDPOINT_OVERRIDE})");
        builder = builder
            .endpoints(vec![url])
            .map_err(|error| error.to_string())?;
    }
    let updater = builder.build().map_err(|error| error.to_string())?;
    updater.check().await.map_err(|error| error.to_string())
}

/// Install and restart: downloads the update the last check found, refuses
/// it unless its signature matches the configured key, installs it and
/// relaunches the app. On Windows the installer relaunches it and this
/// never returns.
#[tauri::command]
pub async fn install_update<R: Runtime>(
    app: AppHandle<R>,
    pending: State<'_, PendingUpdate>,
) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| "No update to install; check for updates first".to_owned())?;
    log::info!("Installing update {}", update.version);
    if let Err(error) = update.download_and_install(|_, _| {}, || {}).await {
        log::error!("Update {} not installed: {error}", update.version);
        return Err(error.to_string());
    }
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_unset_or_blank_override_keeps_the_configured_endpoint() {
        assert_eq!(endpoint_override(None), Ok(None));
        assert_eq!(endpoint_override(Some("  ")), Ok(None));
    }

    #[test]
    fn an_override_names_the_endpoint() {
        let url = endpoint_override(Some(" http://127.0.0.1:8000/latest.json ")).unwrap();
        assert_eq!(url.unwrap().as_str(), "http://127.0.0.1:8000/latest.json");
    }

    #[test]
    fn a_malformed_override_is_an_error_naming_the_variable() {
        let error = endpoint_override(Some("not a url")).unwrap_err();
        assert!(error.contains(ENDPOINT_OVERRIDE), "{error}");
    }
}
