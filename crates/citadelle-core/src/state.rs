//! App state (spec §5.1): `state.json`, a file the app owns, never a config
//! file. This module reads and writes its window layout (spec §12) and the
//! recent repos (spec §11); every other key in the file is kept as is, for
//! the parts that add their own.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::lock::Lock;

/// The key the layout lives under in `state.json`.
const LAYOUT_KEY: &str = "layout";
/// The key the recent repos live under: their roots, most recent first.
const RECENT_KEY: &str = "recentRepos";
/// How many recent repos are kept (spec §11).
const RECENT_LIMIT: usize = 20;
/// App commands save different parts of state from worker threads. Keep
/// each read-modify-write together, including the shared temporary file.
static STATE_WRITES: Mutex<()> = Mutex::new(());

/// The window layout, shared by all repos and restored at launch (spec §12).
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Layout {
    /// Divider positions by divider name, each the share of its container
    /// before the divider (0 to 1). A divider not in the map is at its default.
    pub dividers: BTreeMap<String, f64>,
    pub diff_view: DiffView,
    /// Long diff lines wrap instead of scrolling sideways.
    pub wrap_lines: bool,
    /// The table history style's column widths in pixels, by column name
    /// (#230). A column not in the map has its default width.
    pub history_columns: BTreeMap<String, f64>,
}

/// Native window bounds in physical pixels: outer position and inner size.
/// Separate from the frontend's pane layout so saving either preserves both.
/// The bounds are always the normal (un-maximized) ones; `maximized` says
/// whether the window closed maximized (#135).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct WindowGeometry {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub maximized: bool,
}

/// The app's native windows, each with its own saved geometry.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppWindow {
    Main,
    /// The Settings window (see `GLOSSARY.md`), owned by the main window.
    Settings,
}

impl AppWindow {
    /// The key its geometry lives under in `state.json`.
    fn geometry_key(self) -> &'static str {
        match self {
            AppWindow::Main => "windowGeometry",
            AppWindow::Settings => "settingsWindowGeometry",
        }
    }
}

pub fn load_window_geometry(path: &Path, window: AppWindow) -> Option<WindowGeometry> {
    read_key(path, window.geometry_key()).and_then(|value| serde_json::from_value(value).ok())
}

pub fn save_window_geometry(
    path: &Path,
    window: AppWindow,
    geometry: &WindowGeometry,
) -> io::Result<()> {
    write_key(
        path,
        window.geometry_key(),
        serde_json::to_value(geometry).map_err(io::Error::other)?,
    )
}

/// How the diffs show a file's changes (see `GLOSSARY.md`): one column, or
/// the old file on the left and the new file on the right.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DiffView {
    Unified,
    #[default]
    Split,
}

/// The saved layout, or the default when the file is missing or unreadable.
pub fn load_layout(path: &Path) -> Layout {
    read_key(path, LAYOUT_KEY)
        .and_then(|layout| serde_json::from_value(layout).ok())
        .unwrap_or_default()
}

/// Saves the layout, keeping every other key of the file.
pub fn save_layout(path: &Path, layout: &Layout) -> io::Result<()> {
    let layout = serde_json::to_value(layout).map_err(io::Error::other)?;
    write_key(path, LAYOUT_KEY, layout)
}

/// The key the CSS snippet preferences live under.
const SNIPPETS_KEY: &str = "cssSnippets";

/// The CSS snippet preferences, shared by all repos (see `GLOSSARY.md`).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SnippetPrefs {
    /// The enabled snippets by filename. A missing file keeps its entry, for
    /// when it comes back under the same name.
    pub enabled: std::collections::BTreeSet<String>,
    /// The manual order by filename, set by dragging in Settings; `None` is
    /// alphabetical order. Missing files keep their place, and newly
    /// discovered ones are appended.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order: Option<Vec<String>>,
    /// All snippets are suspended: none applies, the choices stay as they are.
    pub suspended: bool,
}

/// The saved snippet preferences, or the default when there are none.
pub fn load_snippet_prefs(path: &Path) -> SnippetPrefs {
    read_key(path, SNIPPETS_KEY)
        .and_then(|prefs| serde_json::from_value(prefs).ok())
        .unwrap_or_default()
}

/// Changes the saved snippet preferences in one read-modify-write, keeping
/// every other key of the file; answers the saved preferences.
pub fn update_snippet_prefs(
    path: &Path,
    change: impl FnOnce(&mut SnippetPrefs),
) -> io::Result<SnippetPrefs> {
    let mut saved = SnippetPrefs::default();
    update_key(path, SNIPPETS_KEY, |value| {
        let mut prefs: SnippetPrefs = value
            .and_then(|value| serde_json::from_value(value).ok())
            .unwrap_or_default();
        change(&mut prefs);
        saved = prefs.clone();
        serde_json::to_value(prefs).map_err(io::Error::other)
    })?;
    Ok(saved)
}

/// The value under `key`, if the file has it.
pub(crate) fn read_key(path: &Path, key: &str) -> Option<Value> {
    read(path).remove(key)
}

/// Sets `key` to `value`, keeping every other key of the file: a temp file
/// next to it, then renamed over it.
pub(crate) fn write_key(path: &Path, key: &str, value: Value) -> io::Result<()> {
    update_key(path, key, |_| Ok(value))
}

pub(crate) fn update_key(
    path: &Path,
    key: &str,
    update: impl FnOnce(Option<Value>) -> io::Result<Value>,
) -> io::Result<()> {
    locked(path, || {
        let mut state = read(path);
        let value = update(state.remove(key))?;
        state.insert(key.to_owned(), value);
        write(path, state)
    })
}

/// Runs one read-modify-write of app state under the in-process mutex and
/// `state.json.lock`, which the CLI and the MCP server take too (spec §32.1).
fn locked<T>(path: &Path, change: impl FnOnce() -> io::Result<T>) -> io::Result<T> {
    let _write = STATE_WRITES
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let _lock = Lock::take(path).map_err(|error| match error.kind() {
        io::ErrorKind::AlreadyExists => io::Error::new(
            error.kind(),
            format!("Another Citadelle process is saving {}", path.display()),
        ),
        _ => error,
    })?;
    change()
}

/// A repo on the recent repos list (spec §11).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentRepo {
    /// The working tree root, as `git rev-parse --show-toplevel` prints it.
    pub path: String,
    /// The folder no longer exists: shown greyed with "Missing" and Remove.
    pub missing: bool,
}

/// The recent repos, most recent first, each checked for still existing.
pub fn load_recent_repos(path: &Path) -> Vec<RecentRepo> {
    recent_roots(&read(path))
        .into_iter()
        .map(|root| RecentRepo {
            missing: !Path::new(&root).is_dir(),
            path: root,
        })
        .collect()
}

/// Puts `root` first on the recent repos list, once, keeping the 20 most recent.
pub fn remember_repo(path: &Path, root: &str) -> io::Result<()> {
    update_recent(path, |roots| {
        roots.retain(|known| known != root);
        roots.insert(0, root.to_owned());
        roots.truncate(RECENT_LIMIT);
    })
}

/// Takes `root` off the recent repos list (a missing repo's Remove entry).
pub fn forget_repo(path: &Path, root: &str) -> io::Result<()> {
    update_recent(path, |roots| roots.retain(|known| known != root))
}

fn update_recent(path: &Path, change: impl FnOnce(&mut Vec<String>)) -> io::Result<()> {
    locked(path, || {
        let mut state = read(path);
        let mut roots = recent_roots(&state);
        change(&mut roots);
        state.insert(
            RECENT_KEY.to_owned(),
            Value::Array(roots.into_iter().map(Value::String).collect()),
        );
        write(path, state)
    })
}

/// The recent roots as saved; a malformed entry is skipped.
fn recent_roots(state: &Map<String, Value>) -> Vec<String> {
    state
        .get(RECENT_KEY)
        .and_then(Value::as_array)
        .map(|roots| {
            roots
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

/// Writes the whole file: a temp file next to it, then renamed over it.
fn write(path: &Path, state: Map<String, Value>) -> io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let text = serde_json::to_string_pretty(&Value::Object(state)).map_err(io::Error::other)?;
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, text)?;
    fs::rename(&temp, path)
}

/// The file's top-level keys; empty when it is missing or not a JSON object.
fn read(path: &Path) -> Map<String, Value> {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
        .and_then(|value| match value {
            Value::Object(map) => Some(map),
            _ => None,
        })
        .unwrap_or_default()
}

/// Whether this is a release build: `CITADELLE_RELEASE=1` at compile time,
/// which only the release workflow sets. Every other build is a dev build
/// with its own user folder and app id, so a local build never shares data
/// with the installed app.
pub const RELEASE_BUILD: bool = match option_env!("CITADELLE_RELEASE") {
    Some(value) => matches!(value.as_bytes(), b"1"),
    None => false,
};

/// The user folder's name: `Citadelle`, or `Citadelle Dev` in a dev build.
pub const USER_FOLDER_NAME: &str = if RELEASE_BUILD {
    "Citadelle"
} else {
    "Citadelle Dev"
};

/// `%APPDATA%\Citadelle` (spec §5.1), `Citadelle Dev` in a dev build;
/// elsewhere, the XDG config folder. The user file and app state live here.
pub fn user_folder() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .or_else(|| std::env::var_os("XDG_CONFIG_HOME"))
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
        .unwrap_or_default();
    base.join(USER_FOLDER_NAME)
}
