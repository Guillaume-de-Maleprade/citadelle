//! Config loading and live reload in the window (spec §25): the user file,
//! the open repo's repo file and the config change history, each watched;
//! every change reloads the config files and the unreviewed marks together
//! and sends the frontend a fresh `ConfigView`. The app's own saves and
//! reviews come back through the same watcher (spec §2: one reload path):
//! nothing else re-reads them from disk.

use std::collections::BTreeSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use citadelle_core::{
    Action, ConfigChange, ConfigSet, ConfigStore, GraphWidth, Layer, Place, RepoFile, Settings,
    Target, Theme, TimeFormat, Trust, TrustHistory, TrustReview, hash_repo_file,
    load_trust_history, update_trust_history,
};
use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, Debouncer, new_debouncer};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime};

const USER_FILE: &str = "config.toml";
const REPO_FILE: &str = ".citadelle.toml";
/// The frontend listens for this event.
const CHANGED_EVENT: &str = "config-changed";
pub(crate) const DEBOUNCE: Duration = Duration::from_millis(300);
/// How often a reload re-reads when the history moves under it.
const SETTLE_TRIES: usize = 5;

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
    /// The open repo's repo file in effect, when there is one (spec §8).
    pub repo_file: Option<RepoFileView>,
    /// The ids of the unreviewed actions, from the change history (spec §32.2).
    pub unreviewed: Vec<String>,
    /// By action, the agent changes that make it unreviewed: what saving it
    /// in the editor reviews.
    pub unreviewed_changes: std::collections::BTreeMap<String, Vec<String>>,
}

/// The repo file in effect: its trust, for the banner and the greyed actions.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoFileView {
    pub trust: Trust,
    /// The hash of the version in effect; Trust and Ignore name it.
    pub hash: String,
    /// The actions it defines, overrides included ("This repo defines N actions").
    pub action_count: usize,
}

/// The trust review of the repo file in effect (spec §8).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewView {
    pub hash: String,
    #[serde(flatten)]
    pub review: TrustReview,
}

/// The repo file version that loaded last: its raw text and hash.
struct RepoVersion {
    content: String,
    hash: String,
}

struct Inner {
    set: ConfigSet,
    user_path: PathBuf,
    repo_path: Option<PathBuf>,
    repo_watcher: Option<Debouncer<RecommendedWatcher>>,
    /// `state.json`, where trust history lives (spec §5.1).
    state_path: PathBuf,
    /// The open repo's common git dir, which keys its trust history.
    common_dir: String,
    trust: TrustHistory,
    repo_version: Option<RepoVersion>,
    /// The agent changes behind the unreviewed marks, read with the config
    /// files they apply to (spec §32.2).
    unreviewed: Vec<ConfigChange>,
}

/// An action to run, with the agent changes that make it unreviewed: the
/// ones a run from the confirm dialog reviews.
pub struct RunAction {
    pub action: Action,
    pub unreviewed: Vec<ConfigChange>,
}

/// The config of the window, shared with the watcher threads.
#[derive(Clone)]
pub struct Config {
    inner: Arc<Mutex<Inner>>,
    /// Keep the user folder and the change history watches alive.
    user_watchers: Arc<Mutex<Vec<Debouncer<RecommendedWatcher>>>>,
    /// The user folder holding the config change history.
    store: ConfigStore,
}

impl Config {
    /// A config file button only targets entries which actually contribute.
    pub fn file_target(&self, id: Option<&str>) -> Result<(PathBuf, usize), String> {
        let inner = self.inner.lock().unwrap();
        let Some(id) = id else {
            return Ok((inner.user_path.clone(), 1));
        };
        let action = inner
            .set
            .actions()
            .into_iter()
            .find(|action| action.id == id)
            .ok_or_else(|| format!("No action \"{id}\""))?;
        let line = action.entry_line.ok_or("This action is built-in only")?;
        let layer = action.overridden_by.last().copied().unwrap_or(action.layer);
        let path = match layer {
            Layer::User => inner.user_path.clone(),
            Layer::Repo => inner.repo_path.clone().ok_or("No repo is open")?,
            Layer::BuiltIn => return Err("This action is built-in only".to_owned()),
        };
        Ok((path, line))
    }

    pub fn new(state_path: PathBuf) -> Self {
        let user_path = user_folder().join(USER_FILE);
        // The change history sits beside app state, in the user folder.
        let store = ConfigStore::new(
            state_path
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_default(),
        );
        Self {
            store,
            inner: Arc::new(Mutex::new(Inner {
                set: ConfigSet::new(),
                user_path,
                repo_path: None,
                repo_watcher: None,
                state_path,
                common_dir: String::new(),
                trust: TrustHistory::default(),
                repo_version: None,
                unreviewed: Vec::new(),
            })),
            user_watchers: Arc::default(),
        }
    }

    /// Loads the user file and starts watching its folder and the change
    /// history.
    pub fn start<R: Runtime>(&self, app: &AppHandle<R>) -> ConfigView {
        let user_path = self.inner.lock().unwrap().user_path.clone();
        self.reload();
        let history = self.store.changes_folder();
        // A folder must exist to be watched; an empty one is harmless.
        let _ = fs::create_dir_all(&history);
        let mut watchers = Vec::new();
        if let Some(folder) = user_path.parent() {
            let _ = fs::create_dir_all(folder);
            watchers.extend(self.watch(app, folder, |path| file_named(path, USER_FILE)));
        }
        watchers.extend(self.watch(app, &history, |_| true));
        *self.user_watchers.lock().unwrap() = watchers;
        self.view()
    }

    /// Switches the repo file to the one at `root`, watching that folder, and
    /// sends the frontend the new view. `common_dir` keys the trust history.
    pub fn open_repo<R: Runtime>(&self, app: &AppHandle<R>, root: &Path, common_dir: &str) {
        let watcher = self.watch(app, root, |path| file_named(path, REPO_FILE));
        {
            let mut inner = self.inner.lock().unwrap();
            inner.set.close_repo();
            inner.repo_path = Some(root.join(REPO_FILE));
            inner.repo_watcher = watcher;
            inner.trust = load_trust_history(&inner.state_path, common_dir);
            inner.common_dir = common_dir.to_owned();
            inner.repo_version = None;
        }
        self.reload();
        let _ = app.emit(CHANGED_EVENT, self.view());
    }

    /// No repo is shown: drops the repo file and its watch, and sends the
    /// frontend the new view.
    pub fn close_repo<R: Runtime>(&self, app: &AppHandle<R>) {
        {
            let mut inner = self.inner.lock().unwrap();
            inner.set.close_repo();
            inner.repo_path = None;
            inner.repo_watcher = None;
            inner.trust = TrustHistory::default();
            inner.common_dir = String::new();
            inner.repo_version = None;
        }
        self.reload();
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
        let repo_file = inner
            .set
            .repo_trust()
            .zip(inner.repo_version.as_ref())
            .zip(inner.set.repo_file())
            .filter(|_| inner.set.repo_error().is_none())
            .map(|((trust, version), file)| RepoFileView {
                trust,
                hash: version.hash.clone(),
                action_count: file.actions.len(),
            });
        let mut unreviewed_changes = std::collections::BTreeMap::<String, Vec<String>>::new();
        for change in &inner.unreviewed {
            unreviewed_changes
                .entry(change.action.clone())
                .or_default()
                .push(change.id.clone());
        }
        ConfigView {
            settings: inner.set.settings(),
            actions: inner.set.actions(),
            errors,
            warnings: inner.set.warnings(),
            repo_file,
            unreviewed: inner
                .unreviewed
                .iter()
                .map(|change| change.action.clone())
                .collect::<BTreeSet<_>>()
                .into_iter()
                .collect(),
            unreviewed_changes,
        }
    }

    /// The config store the action editor writes through (spec §29.1).
    pub fn store(&self) -> &ConfigStore {
        &self.store
    }

    /// The user file, or the open repo's repo file when `repo` is set.
    pub fn target(&self, repo: bool) -> Result<Target, String> {
        if !repo {
            return Ok(Target::User);
        }
        let inner = self.inner.lock().unwrap();
        let path = inner.repo_path.clone().ok_or("No repo is open")?;
        Ok(Target::Repo(RepoFile {
            path,
            trust_key: inner.common_dir.clone(),
        }))
    }

    /// The file holding action `id`: its repo file for a repo action, else
    /// the user file (an override for a built-in, spec §33.4).
    pub fn target_of(&self, id: &str) -> Result<Target, String> {
        let layer = self
            .view()
            .actions
            .into_iter()
            .find(|action| action.id == id)
            .ok_or_else(|| format!("No action \"{id}\""))?
            .layer;
        self.target(layer == Layer::Repo)
    }

    /// The agent changes behind the unreviewed marks, as the watcher last
    /// read them.
    pub fn unreviewed_changes(&self) -> Vec<ConfigChange> {
        self.inner.lock().unwrap().unreviewed.clone()
    }

    pub fn run_action(&self, place: Option<Place>, id: &str) -> Result<RunAction, String> {
        let inner = self.inner.lock().unwrap();
        let action = actions_for(&inner, place)
            .into_iter()
            .find(|action| action.id == id)
            .ok_or_else(|| format!("No action \"{id}\" in this place"))?;
        if action.untrusted {
            return Err(crate::runs::NOT_TRUSTED.to_owned());
        }
        let unreviewed = inner
            .unreviewed
            .iter()
            .filter(|change| change.action == id)
            .cloned()
            .collect();
        Ok(RunAction { action, unreviewed })
    }

    pub fn repo_path(&self) -> Option<PathBuf> {
        self.inner.lock().unwrap().repo_path.clone()
    }

    pub fn action_history(&self, id: &str) -> Vec<citadelle_core::ConfigChangeView> {
        let path = self.inner.lock().unwrap().repo_path.clone();
        self.store.history_in(id, path.as_deref())
    }

    /// Records that the window reviewed action `id`, run from the confirm
    /// dialog (spec §32.2). `true` when it was unreviewed.
    #[cfg(test)]
    pub fn clear_unreviewed(&self, id: &str) -> Result<bool, String> {
        let mut cleared = false;
        for change in self
            .unreviewed_changes()
            .into_iter()
            .filter(|change| change.action == id)
        {
            self.store
                .review_config_change(change)
                .map_err(|error| error.to_string())?;
            cleared = true;
        }
        Ok(cleared)
    }

    /// The trust review of the repo file in effect, diffed against the latest
    /// trusted version; `None` when there is nothing to review.
    pub fn review(&self) -> Option<ReviewView> {
        let inner = self.inner.lock().unwrap();
        let version = inner.repo_version.as_ref()?;
        let review = inner
            .set
            .repo_review(&version.content, inner.trust.latest_trusted.as_deref())?;
        Some(ReviewView {
            hash: version.hash.clone(),
            review,
        })
    }

    /// Trusts or ignores the repo file version whose hash is `hash` (the
    /// window only, spec §8), records it in app state and sends the frontend
    /// the new view. Refused when the file changed since the review showed it.
    pub fn decide_trust<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        hash: &str,
        trust: Trust,
    ) -> Result<(), String> {
        {
            let mut guard = self.inner.lock().unwrap();
            let inner = &mut *guard;
            let Some(version) = inner.repo_version.as_ref().filter(|v| v.hash == hash) else {
                return Err("The repo file changed since this review; review it again".to_owned());
            };
            // A watcher is debounced: check the bytes on disk before accepting
            // the decision, rather than approving a cached, possibly stale file.
            let bytes = inner
                .repo_path
                .as_ref()
                .and_then(|path| fs::read(path).ok());
            if inner.set.repo_error().is_some()
                || bytes.as_deref().map(hash_repo_file).as_deref() != Some(hash)
            {
                return Err("The repo file changed since this review; review it again".to_owned());
            }
            if trust == Trust::Untrusted {
                return Err("Choose Trust or Ignore".to_owned());
            }
            // Read fresh: the CLI and the MCP server add hashes too (spec §32.1).
            let history =
                update_trust_history(
                    &inner.state_path,
                    &inner.common_dir,
                    |history| match trust {
                        Trust::Trusted => history.trust(&version.hash, &version.content),
                        _ => history.ignore(&version.hash),
                    },
                )
                .map_err(|error| format!("Trust not saved: {error}"))?;
            inner.trust = history;
            inner.set.set_repo_trust(trust);
        }
        let _ = app.emit(CHANGED_EVENT, self.view());
        Ok(())
    }

    /// The actions that show in `place`, in place order.
    pub fn actions_in(&self, place: Place) -> Vec<Action> {
        self.inner.lock().unwrap().set.actions_in(place)
    }

    /// `None` is the shortcut launch path, including actions with no place.
    pub fn actions_for(&self, place: Option<Place>) -> Vec<Action> {
        actions_for(&self.inner.lock().unwrap(), place)
    }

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

    fn reload_user(&self) {
        let path = self.inner.lock().unwrap().user_path.clone();
        if let Some(bytes) = read(&path) {
            let name = path.display().to_string();
            let text = bytes.map(|bytes| String::from_utf8_lossy(&bytes).into_owned());
            let _ = self
                .inner
                .lock()
                .unwrap()
                .set
                .load_user(&name, text.as_deref());
        }
    }

    /// Reloads both config files and the unreviewed marks as one snapshot.
    /// The history is read before and after the files and the read repeats
    /// until it held still, so every mark's change is in the loaded files and
    /// every agent write in them has its mark (a store write records its
    /// change before replacing the file).
    fn reload(&self) {
        let repo = self.repo_path();
        let mut unreviewed = self.store.unreviewed_changes(repo.as_deref());
        for _ in 0..SETTLE_TRIES {
            self.reload_user();
            self.reload_repo();
            let after = self.store.unreviewed_changes(repo.as_deref());
            let settled = after == unreviewed;
            unreviewed = after;
            if settled {
                break;
            }
        }
        self.inner.lock().unwrap().unreviewed = unreviewed;
    }

    fn reload_repo(&self) {
        let Some(path) = self.inner.lock().unwrap().repo_path.clone() else {
            return;
        };
        if let Some(bytes) = read(&path) {
            let name = path.display().to_string().replace('\\', "/");
            let version = bytes.map(|bytes| RepoVersion {
                hash: hash_repo_file(&bytes),
                content: String::from_utf8_lossy(&bytes).into_owned(),
            });
            let mut inner = self.inner.lock().unwrap();
            // A CLI or MCP write to a trusted repo file trusts its new hash
            // in app state just before the file changes (spec §32.1).
            inner.trust = load_trust_history(&inner.state_path, &inner.common_dir);
            // Trust is decided by the raw bytes' hash (spec §8).
            let trust = version.as_ref().map_or(Trust::Untrusted, |version| {
                inner.trust.trust_of(&version.hash)
            });
            let text = version.as_ref().map(|version| version.content.as_str());
            if inner.set.load_repo(&name, text, trust).is_ok() {
                inner.repo_version = version;
            }
        }
    }

    /// Watches `folder` (not its subfolders) for changes to the files
    /// `watched` picks; each debounced burst reloads and emits the new view.
    fn watch<R: Runtime>(
        &self,
        app: &AppHandle<R>,
        folder: &Path,
        watched: fn(&Path) -> bool,
    ) -> Option<Debouncer<RecommendedWatcher>> {
        let config = self.clone();
        let app = app.clone();
        let mut debouncer = new_debouncer(DEBOUNCE, move |result: DebounceEventResult| {
            let touched = match result {
                Ok(events) => events.iter().any(|event| watched(&event.path)),
                // An overflow or watch error: reload to be safe.
                Err(_) => true,
            };
            if touched {
                config.reload();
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

#[cfg(test)]
mod tests;

fn actions_for(inner: &Inner, place: Option<Place>) -> Vec<Action> {
    if let Some(place) = place {
        return inner.set.actions_in(place);
    }
    inner
        .set
        .actions()
        .into_iter()
        .filter(|action| {
            !action.untrusted
                && action.enabled
                && (!action.ai || inner.set.settings().ai_actions)
                && action.shortcut.is_some()
        })
        .collect()
}

fn file_named(path: &Path, name: &str) -> bool {
    path.file_name().is_some_and(|file| file == name)
}

/// The file's raw bytes, `Some(None)` when it doesn't exist, or `None` when
/// it can't be read right now (held by another program): the reload is skipped.
fn read(path: &Path) -> Option<Option<Vec<u8>>> {
    for attempt in 0..5 {
        match fs::read(path) {
            Ok(bytes) => return Some(Some(bytes)),
            Err(error) if error.kind() == ErrorKind::NotFound => return Some(None),
            Err(_) if attempt < 4 => thread::sleep(Duration::from_millis(50)),
            Err(_) => return None,
        }
    }
    None
}

pub(crate) use citadelle_core::user_folder;
