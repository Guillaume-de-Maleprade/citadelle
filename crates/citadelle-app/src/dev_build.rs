//! A dev build's own identity, so it never shares data with the installed
//! app. Every build except the release workflow's is a dev build
//! (`citadelle_core::RELEASE_BUILD`). It takes the product name and app id
//! from `tauri.dev.conf.json`; the app id keys the WebView2 data, the log
//! folder and the single-instance lock. `scripts/build-release.ps1` passes
//! the same file to `tauri bundle`, so a local installer is separate too.

use serde::Deserialize;
use tauri::{Context, Runtime};

/// The fields of `tauri.dev.conf.json` the app applies at startup.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DevIdentity {
    product_name: String,
    identifier: String,
}

fn dev_identity() -> DevIdentity {
    serde_json::from_str(include_str!("../tauri.dev.conf.json"))
        .expect("tauri.dev.conf.json names productName and identifier")
}

/// `context` as this build runs it: unchanged in a release build, with the
/// dev identity in a dev build.
pub fn context<R: Runtime>(context: Context<R>) -> Context<R> {
    if citadelle_core::RELEASE_BUILD {
        context
    } else {
        with_dev_identity(context)
    }
}

fn with_dev_identity<R: Runtime>(mut context: Context<R>) -> Context<R> {
    let dev = dev_identity();
    let config = context.config_mut();
    for window in &mut config.app.windows {
        window.title = dev.product_name.clone();
    }
    config.product_name = Some(dev.product_name);
    config.identifier = dev.identifier;
    context
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_dev_build_has_its_own_app_id_name_and_window_title() {
        let context: Context<tauri::test::MockRuntime> =
            with_dev_identity(tauri::generate_context!());
        let config = context.config();
        assert_eq!(config.identifier, "dev.citadelle.app.dev");
        assert_eq!(config.product_name.as_deref(), Some("Citadelle Dev"));
        assert!(
            config
                .app
                .windows
                .iter()
                .all(|w| w.title == "Citadelle Dev")
        );
    }

    #[test]
    fn the_dev_app_id_differs_from_the_shipped_one() {
        let shipped: Context<tauri::test::MockRuntime> = tauri::generate_context!();
        assert_ne!(shipped.config().identifier, dev_identity().identifier);
    }
}
