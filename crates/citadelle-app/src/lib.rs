//! The Citadelle window: the Tauri commands the Angular frontend calls
//! (spec §2). Each command's TypeScript twin lives in `app/src/app/commands`.

mod config;

use std::sync::Mutex;

use citadelle_core::Theme;
use citadelle_git::{Commit, Repo};
use config::{Config, ConfigView};
use tauri::{AppHandle, State};

/// History pages hold 500 commits (spec §3).
const HISTORY_PAGE_SIZE: usize = 500;

/// The one open repo (spec §1: one repo at a time).
#[derive(Default)]
struct OpenRepo(Mutex<Option<Repo>>);

impl OpenRepo {
    fn get(&self) -> Result<Repo, String> {
        self.0
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "No repo is open".to_owned())
    }
}

/// Runs blocking git work off the main thread.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())?
}

/// The startup git check: the version found, or the message to show.
#[tauri::command]
async fn check_git() -> Result<String, String> {
    blocking(|| citadelle_git::check_git().map(|version| version.to_string())).await
}

/// Opens the repo holding `path` and makes it the open repo.
#[tauri::command]
async fn open_repo(
    path: String,
    app: AppHandle,
    open: State<'_, OpenRepo>,
    config: State<'_, Config>,
) -> Result<Repo, String> {
    let repo =
        blocking(move || Repo::open(path.as_ref()).map_err(|error| error.to_string())).await?;
    *open.0.lock().unwrap() = Some(repo.clone());
    // Switching repo replaces the repo file and its watch (spec §11, §25).
    let config = config.inner().clone();
    let root = repo.root.clone();
    blocking(move || {
        config.open_repo(&app, root.as_ref());
        Ok(())
    })
    .await?;
    Ok(repo)
}

/// Loads the config at startup and starts watching the user file's folder.
#[tauri::command]
async fn load_config(app: AppHandle, config: State<'_, Config>) -> Result<ConfigView, String> {
    let config = config.inner().clone();
    blocking(move || Ok(config.start(&app))).await
}

/// Saves `[settings] theme` (spec §13.5, §27); the watcher brings the change back.
#[tauri::command]
async fn set_theme(theme: String, config: State<'_, Config>) -> Result<(), String> {
    let theme = match theme.as_str() {
        "dark" => Theme::Dark,
        "light" => Theme::Light,
        other => return Err(format!("Unknown theme \"{other}\"")),
    };
    let config = config.inner().clone();
    blocking(move || config.save_theme(theme)).await
}

/// One page of the open repo's HEAD history, from commit `skip` on.
#[tauri::command]
async fn history_page(skip: usize, open: State<'_, OpenRepo>) -> Result<Vec<Commit>, String> {
    let repo = open.get()?;
    blocking(move || {
        repo.history_page(skip, HISTORY_PAGE_SIZE)
            .map_err(|error| error.to_string())
    })
    .await
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(OpenRepo::default())
        .manage(Config::new())
        .invoke_handler(tauri::generate_handler![
            check_git,
            open_repo,
            history_page,
            load_config,
            set_theme
        ])
        .run(tauri::generate_context!())
        .expect("error while running Citadelle");
}
