//! The `[settings]` model (spec §5.2, §27): each setting's values, the
//! effective settings and what one file sets.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    /// Follows the OS light or dark setting (spec §13.5).
    #[default]
    System,
    Light,
    Dark,
}

impl Theme {
    pub const ALL: [Theme; 3] = [Theme::System, Theme::Light, Theme::Dark];

    /// The value as `[settings] theme` writes it.
    pub fn as_str(self) -> &'static str {
        match self {
            Theme::System => "system",
            Theme::Light => "light",
            Theme::Dark => "dark",
        }
    }
}

/// How history dates show the time of day (spec §27): the OS choice, or
/// forced to 24-hour or 12-hour.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum TimeFormat {
    #[default]
    #[serde(rename = "system")]
    System,
    #[serde(rename = "24h")]
    H24,
    #[serde(rename = "12h")]
    H12,
}

impl TimeFormat {
    /// Twin of the `TIME_FORMATS` labels in
    /// `app/src/app/settings/settings-content.ts`, which list them in this order.
    pub const ALL: [TimeFormat; 3] = [TimeFormat::System, TimeFormat::H24, TimeFormat::H12];

    /// The value as `[settings] time_format` writes it.
    pub fn as_str(self) -> &'static str {
        match self {
            TimeFormat::System => "system",
            TimeFormat::H24 => "24h",
            TimeFormat::H12 => "12h",
        }
    }
}

/// How wide the history list's graph column is (spec §27): each row only as
/// wide as its own lanes, or as wide as the widest loaded row.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum GraphWidth {
    #[default]
    #[serde(rename = "per-row")]
    PerRow,
    #[serde(rename = "fixed")]
    Fixed,
}

impl GraphWidth {
    /// Twin of the `GRAPH_WIDTHS` labels in
    /// `app/src/app/settings/settings-content.ts`, which list them in this order.
    pub const ALL: [GraphWidth; 2] = [GraphWidth::PerRow, GraphWidth::Fixed];

    /// The value as `[settings] graph_width` writes it.
    pub fn as_str(self) -> &'static str {
        match self {
            GraphWidth::PerRow => "per-row",
            GraphWidth::Fixed => "fixed",
        }
    }
}

/// How the history list shows a commit (spec §27): two lines per commit, or
/// one line in columns under a header row (#230).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum HistoryStyle {
    #[default]
    Stacked,
    Table,
}

impl HistoryStyle {
    /// Twin of the `HISTORY_STYLES` labels in
    /// `app/src/app/settings/settings-content.ts`, which list them in this order.
    pub const ALL: [HistoryStyle; 2] = [HistoryStyle::Stacked, HistoryStyle::Table];

    /// The value as `[settings] history_style` writes it.
    pub fn as_str(self) -> &'static str {
        match self {
            HistoryStyle::Stacked => "stacked",
            HistoryStyle::Table => "table",
        }
    }
}

/// Which parts of the commit graph glow (spec §27): none, all, the selected
/// row's lane, or the lane under the mouse.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum GraphGlow {
    Off,
    All,
    #[default]
    Selected,
    Hover,
}

impl GraphGlow {
    /// Twin of the `GRAPH_GLOWS` labels in
    /// `app/src/app/settings/settings-content.ts`, which list them in this order.
    pub const ALL: [GraphGlow; 4] = [
        GraphGlow::Off,
        GraphGlow::All,
        GraphGlow::Selected,
        GraphGlow::Hover,
    ];

    /// The value as `[settings] graph_glow` writes it.
    pub fn as_str(self) -> &'static str {
        match self {
            GraphGlow::Off => "off",
            GraphGlow::All => "all",
            GraphGlow::Selected => "selected",
            GraphGlow::Hover => "hover",
        }
    }
}

/// The effective `[settings]`, defaults filled in (spec §5.2).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub theme: Theme,
    pub ai_actions: bool,
    pub time_format: TimeFormat,
    /// Stacked or table rows in the history list (#230), stacked by default.
    pub history_style: HistoryStyle,
    /// The commit graph in the history list (spec §14), on by default.
    pub graph: bool,
    pub graph_width: GraphWidth,
    /// The neon glow under the graph's lines (#135), on the selected row's lane by default.
    pub graph_glow: GraphGlow,
    /// Merges collapsed in the history list (spec §14), on by default; only
    /// with the graph on.
    pub collapse_merges: bool,
    /// Each repo remembers whether its branch tree is shown, instead of one
    /// window-wide state (spec §19.1); off by default.
    pub branch_tree_per_repo: bool,
    /// A worktree's tab joins a group with its repo's other tab (#173); on by default.
    pub group_worktree_tabs: bool,
}

/// Twin of `DEFAULT_SETTINGS` in `app/src/app/commands/commands.ts`, the
/// settings before the config first loads: change both together.
impl Default for Settings {
    fn default() -> Self {
        Settings {
            theme: Theme::default(),
            ai_actions: false,
            time_format: TimeFormat::default(),
            history_style: HistoryStyle::default(),
            graph: true,
            graph_width: GraphWidth::default(),
            graph_glow: GraphGlow::default(),
            collapse_merges: true,
            branch_tree_per_repo: false,
            group_worktree_tabs: true,
        }
    }
}

/// `[settings]` as one file writes it: only the keys it sets.
///
/// Serializes with the file's snake_case keys, an unset key left out, as the
/// save writes it; deserializes from the camelCase partial settings the
/// frontend sends, an unknown key refused.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all(deserialize = "camelCase"), deny_unknown_fields)]
pub struct SettingsEntry {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub theme: Option<Theme>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ai_actions: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time_format: Option<TimeFormat>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub history_style: Option<HistoryStyle>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub graph: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub graph_width: Option<GraphWidth>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub graph_glow: Option<GraphGlow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub collapse_merges: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch_tree_per_repo: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_worktree_tabs: Option<bool>,
}
