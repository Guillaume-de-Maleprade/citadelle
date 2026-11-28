//! The open tabs in app state (`docs/spec/tabs.md`): their order, their
//! groups and the shown tab, restored at start.

use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::state::{read_key, write_key};

/// The key the tabs live under in `state.json`.
const TABS_KEY: &str = "tabs";

/// The window's tabs as saved: the row order, the groups and the shown tab.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SavedTabs {
    /// In row order.
    pub tabs: Vec<SavedTab>,
    pub groups: Vec<SavedGroup>,
    /// The index in `tabs` of the shown tab.
    pub shown: usize,
}

/// One tab: its repo's working tree root, `None` for an empty tab.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SavedTab {
    pub path: Option<String>,
    /// The id of the group holding it, if any.
    pub group: Option<u32>,
}

/// A tab group: a chip with an optional name and a color, collapsed or not.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedGroup {
    pub id: u32,
    /// Empty: the chip shows a colored dot.
    #[serde(default)]
    pub name: String,
    pub color: GroupColor,
    #[serde(default)]
    pub collapsed: bool,
}

/// A tab group's color: one of the 8 commit graph lane tokens, in lane
/// order (`--lane-0` … `--lane-7`). Twin: `GROUP_COLORS` in
/// `app/src/app/tabs/tab-row.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GroupColor {
    Purple,
    Blue,
    Green,
    Orange,
    Pink,
    Cyan,
    Lime,
    Grey,
}

/// The saved tabs; none when the file is missing, unreadable or holds an
/// unknown value.
pub fn load_tabs(path: &Path) -> SavedTabs {
    read_key(path, TABS_KEY)
        .and_then(|tabs| serde_json::from_value(tabs).ok())
        .unwrap_or_default()
}

/// Saves the tabs, keeping every other key of the file.
pub fn save_tabs(path: &Path, tabs: &SavedTabs) -> io::Result<()> {
    let tabs = serde_json::to_value(tabs).map_err(io::Error::other)?;
    write_key(path, TABS_KEY, tabs)
}
