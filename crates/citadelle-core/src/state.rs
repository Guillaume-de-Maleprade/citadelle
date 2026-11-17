//! App state (spec §5.1): `state.json`, a file the app owns, never a config
//! file. This module reads and writes its window layout (spec §12); every
//! other key in the file is kept as is, for the parts that add their own.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// The key the layout lives under in `state.json`.
const LAYOUT_KEY: &str = "layout";
// Tauri commands can save layout and trust on different threads. Keep the
// entire read-modify-rename sequence together so neither drops the other's key.
static STATE_WRITES: Mutex<()> = Mutex::new(());

/// The window layout, shared by all repos and restored at launch (spec §12).
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Layout {
    /// Divider positions by divider name, each the share of its container
    /// before the divider (0 to 1). A divider not in the map is at its default.
    pub dividers: BTreeMap<String, f64>,
    pub zone_orientation: ZoneOrientation,
}

/// How the Unstaged and Staged zones sit in the changes pane.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ZoneOrientation {
    #[default]
    SideBySide,
    Stacked,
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
    let _write = STATE_WRITES
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    let mut state = read(path);
    let value = update(state.remove(key))?;
    state.insert(key.to_owned(), value);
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
