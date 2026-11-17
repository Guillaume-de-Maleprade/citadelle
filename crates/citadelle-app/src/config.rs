//! Config loading and live reload in the window (spec §25): the user file and
//! the open repo's repo file, each watched; every change reloads that file and
//! sends the frontend a fresh `ConfigView`. The app's own saves come back
//! through the same watcher (spec §2: one reload path).

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use citadelle_core::{Action, ConfigSet, Place, Settings, Theme};
use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, Debouncer, new_debouncer};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

const USER_FILE: &str = "config.toml";
const REPO_FILE: &str = ".citadelle.toml";
/// The frontend listens for this event.
const CHANGED_EVENT: &str = "config-changed";
const DEBOUNCE: Duration = Duration::from_millis(300);

/// A file that failed to load, with the shared error text (spec §5.5).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileError {
    pub file: String,
    pub message: String,
}

/// What the frontend sees of the config.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigView {
    pub settings: Settings,
    pub actions: Vec<Action>,
    /// One per file whose current version fails; its last good version stays.
    pub errors: Vec<FileError>,
    pub warnings: Vec<String>,
}

struct Inner {
    set: ConfigSet,
    user_path: PathBuf,
    repo_path: Option<PathBuf>,
    repo_watcher: Option<Debouncer<RecommendedWatcher>>,
}

/// The config of the window, shared with the watcher threads.
#[derive(Clone)]
pub struct Config {
    inner: Arc<Mutex<Inner>>,
    /// Keeps the user folder watch alive.
    user_watcher: Arc<Mutex<Option<Debouncer<RecommendedWatcher>>>>,
}

impl Config {
    pub fn new() -> Self {
        let user_path = user_folder().join(USER_FILE);
        Self {
            inner: Arc::new(Mutex::new(Inner {
                set: ConfigSet::new(),
                user_path,
                repo_path: None,
                repo_watcher: None,
            })),
            user_watcher: Arc::default(),
        }
    }

    /// Loads the user file and starts watching its folder.
    pub fn start(&self, app: &AppHandle) -> ConfigView {
        let user_path = self.inner.lock().unwrap().user_path.clone();
        self.reload_user();
        if let Some(folder) = user_path.parent() {
            // The folder must exist to be watched; an empty one is harmless.
            let _ = fs::create_dir_all(folder);
            *self.user_watcher.lock().unwrap() =
                self.watch(app, folder, USER_FILE, Self::reload_user);
        }
        self.view()
    }

    /// Switches the repo file to the one at `root`, watching that folder, and
    /// sends the frontend the new view.
    pub fn open_repo(&self, app: &AppHandle, root: &Path) {
        let watcher = self.watch(app, root, REPO_FILE, Self::reload_repo);
        {
            let mut inner = self.inner.lock().unwrap();
            inner.set.close_repo();
            inner.repo_path = Some(root.join(REPO_FILE));
            inner.repo_watcher = watcher;
        }
        self.reload_repo();
        let _ = app.emit(CHANGED_EVENT, self.view());
    }

    pub fn view(&self) -> ConfigView {
        let inner = self.inner.lock().unwrap();
        let errors = [inner.set.user_error(), inner.set.repo_error()]
            .into_iter()
            .flatten()
            .map(|error| FileError {
                file: error.file.clone(),
                message: error.to_string(),
            })
            .collect();
        ConfigView {
            settings: inner.set.settings(),
            actions: inner.set.actions(),
            errors,
            warnings: inner.set.warnings(),
        }
    }

    /// The actions that show in `place`, in place order.
    pub fn actions_in(&self, place: Place) -> Vec<Action> {
        self.inner.lock().unwrap().set.actions_in(place)
    }

    /// `None` is the shortcut launch path, including actions with no place.
    pub fn actions_for(&self, place: Option<Place>) -> Vec<Action> {
        if let Some(place) = place {
            return self.actions_in(place);
        }
        let inner = self.inner.lock().unwrap();
        inner
            .set
            .actions()
            .into_iter()
            .filter(|action| action.enabled && (!action.ai || inner.set.settings().ai_actions))
            .filter(|action| action.shortcut.is_some())
            .collect()
    }

    pub fn save_ai_actions(&self, enabled: bool) -> Result<(), String> {
        let inner = self.inner.lock().unwrap();
        if let Some(error) = inner.set.user_error() {
            return Err(format!(
                "Settings not saved: the user file has an error.\n{error}"
            ));
        }
        citadelle_core::save_ai_actions(&inner.user_path, enabled)
            .map_err(|error| error.to_string())
    }

    /// Saves `theme` to the user file (spec §27). A user file that fails to
    /// load is never written over. The watcher reloads the result.
    pub fn save_theme(&self, theme: Theme) -> Result<(), String> {
        let path = {
            let inner = self.inner.lock().unwrap();
            if let Some(error) = inner.set.user_error() {
                return Err(format!(
                    "Settings not saved: the user file has an error.\n{error}"
                ));
            }
            inner.user_path.clone()
        };
        citadelle_core::save_theme(&path, theme).map_err(|error| error.to_string())
    }

    fn reload_user(&self) {
        let path = self.inner.lock().unwrap().user_path.clone();
        if let Some(text) = read(&path) {
            let name = path.display().to_string();
            let _ = self
                .inner
                .lock()
                .unwrap()
                .set
                .load_user(&name, text.as_deref());
        }
    }

    fn reload_repo(&self) {
        let Some(path) = self.inner.lock().unwrap().repo_path.clone() else {
            return;
        };
        if let Some(text) = read(&path) {
            let name = path.display().to_string().replace('\\', "/");
            let _ = self
                .inner
                .lock()
                .unwrap()
                .set
                .load_repo(&name, text.as_deref());
        }
    }

    /// Watches `folder` (not its subfolders) for changes to `file_name`; each
    /// debounced burst reloads through `reload` and emits the new view.
    fn watch(
        &self,
        app: &AppHandle,
        folder: &Path,
        file_name: &'static str,
        reload: fn(&Self),
    ) -> Option<Debouncer<RecommendedWatcher>> {
        let config = self.clone();
        let app = app.clone();
        let mut debouncer = new_debouncer(DEBOUNCE, move |result: DebounceEventResult| {
            let touched = match result {
                Ok(events) => events
                    .iter()
                    .any(|event| event.path.file_name().is_some_and(|name| name == file_name)),
                // An overflow or watch error: reload to be safe.
                Err(_) => true,
            };
            if touched {
                reload(&config);
                let _ = app.emit(CHANGED_EVENT, config.view());
            }
        })
        .ok()?;
        debouncer
            .watcher()
            .watch(folder, RecursiveMode::NonRecursive)
            .ok()?;
        Some(debouncer)
    }
}

/// The file's text, `Some(None)` when it doesn't exist, or `None` when it
/// can't be read right now (held by another program): the reload is skipped.
fn read(path: &Path) -> Option<Option<String>> {
    for attempt in 0..5 {
        match fs::read(path) {
            Ok(bytes) => return Some(Some(String::from_utf8_lossy(&bytes).into_owned())),
            Err(error) if error.kind() == ErrorKind::NotFound => return Some(None),
            Err(_) if attempt < 4 => thread::sleep(Duration::from_millis(50)),
            Err(_) => return None,
        }
    }
    None
}

/// `%APPDATA%\Citadelle` (spec §5.1); elsewhere, the XDG config folder. The
/// user file and app state live here.
pub(crate) fn user_folder() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .or_else(|| std::env::var_os("XDG_CONFIG_HOME"))
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
        .unwrap_or_default();
    base.join("Citadelle")
}
