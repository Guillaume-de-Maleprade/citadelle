//! The config model (spec §5, §6): what each file holds and the effective
//! actions after combining the layers.

use serde::{Deserialize, Serialize};

/// A config layer, bottom-up (spec §5.1).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Layer {
    BuiltIn,
    User,
    Repo,
}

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

/// Where an action shows (spec §6.2).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Place {
    Toolbar,
    Palette,
    Commit,
    Working,
    File,
    Branch,
    CommitBox,
}

impl Place {
    /// Every place, in spec order.
    pub const ALL: [Place; 7] = [
        Place::Toolbar,
        Place::Palette,
        Place::Commit,
        Place::Working,
        Place::File,
        Place::Branch,
        Place::CommitBox,
    ];

    /// The place's name as config files write it.
    pub fn as_str(self) -> &'static str {
        match self {
            Place::Toolbar => "toolbar",
            Place::Palette => "palette",
            Place::Commit => "commit",
            Place::Working => "working",
            Place::File => "file",
            Place::Branch => "branch",
            Place::CommitBox => "commit-box",
        }
    }

    pub(crate) fn from_name(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|place| place.as_str() == name)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind", content = "message")]
pub enum Confirm {
    Yes,
    Message(String),
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Output {
    #[default]
    Log,
    Message,
}

/// How an action's button arranges its icon and label (spec §20).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ActionLayout {
    #[default]
    IconLeft,
    IconRight,
    IconOnly,
}

impl ActionLayout {
    /// The layout's name as config files write it.
    pub fn as_str(self) -> &'static str {
        match self {
            ActionLayout::IconLeft => "icon-left",
            ActionLayout::IconRight => "icon-right",
            ActionLayout::IconOnly => "icon-only",
        }
    }

    pub(crate) fn from_name(name: &str) -> Option<Self> {
        [Self::IconLeft, Self::IconRight, Self::IconOnly]
            .into_iter()
            .find(|layout| layout.as_str() == name)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "type")]
pub enum InputKind {
    Text {
        default: Option<String>,
    },
    Choice {
        options: Vec<String>,
        default: Option<String>,
    },
    Checkbox {
        value: String,
        default: bool,
    },
    Branch {
        default: Option<String>,
    },
}

/// One value asked for before a run (spec §6.4).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Input {
    pub name: String,
    pub title: Option<String>,
    #[serde(flatten)]
    pub kind: InputKind,
}

/// One `[[action]]` block as a file writes it: only the fields it sets.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ActionEntry {
    pub id: String,
    /// The line of the entry's `[[action]]` header.
    pub line: usize,
    pub label: Option<String>,
    pub description: Option<String>,
    pub command: Option<String>,
    pub places: Option<Vec<Place>>,
    pub multi: Option<bool>,
    pub inputs: Option<Vec<Input>>,
    pub confirm: Option<Confirm>,
    pub icon: Option<String>,
    pub layout: Option<ActionLayout>,
    pub shortcut: Option<String>,
    pub shortcut_warning: Option<String>,
    pub enabled: Option<bool>,
    pub output: Option<Output>,
    pub timeout: Option<u64>,
    pub ai: Option<bool>,
    pub detach: Option<bool>,
}

/// A file that loaded: its settings, its entries in file order, and warnings
/// that did not reject it (a malformed shortcut, spec §5.5).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LayerFile {
    pub settings: Option<SettingsEntry>,
    pub actions: Vec<ActionEntry>,
    pub warnings: Vec<String>,
}

/// An effective action after combining the layers (spec §5.3).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Action {
    pub id: String,
    /// The layer that defines it.
    pub layer: Layer,
    /// The layers whose overrides change it, bottom-up.
    pub overridden_by: Vec<Layer>,
    /// Source of every effective config field, including defaults from its defining layer.
    pub field_sources: std::collections::BTreeMap<String, Layer>,
    /// Latest applied file entry; built-in-only actions have no file line.
    pub entry_line: Option<usize>,
    pub label: String,
    pub description: Option<String>,
    pub command: String,
    pub places: Vec<Place>,
    pub multi: bool,
    pub inputs: Vec<Input>,
    pub confirm: Option<Confirm>,
    pub icon: Option<String>,
    pub layout: ActionLayout,
    pub shortcut: Option<String>,
    /// Why the configured shortcut is ignored; exposed in the actions list.
    pub shortcut_warning: Option<String>,
    pub enabled: bool,
    pub output: Output,
    pub timeout: Option<u64>,
    pub ai: bool,
    /// A detached action (spec §6.1): its run ends once the command started.
    pub detach: bool,
    /// It comes from an untrusted or ignored repo file: it shows greyed out
    /// and never runs (spec §8).
    pub untrusted: bool,
}

impl Action {
    /// A new action from an entry that has `label` and `command`.
    pub(crate) fn new(entry: &ActionEntry, layer: Layer) -> Self {
        let mut action = Action {
            id: entry.id.clone(),
            layer,
            overridden_by: Vec::new(),
            field_sources: crate::parse::ACTION_KEYS
                .iter()
                .map(|field| ((*field).to_owned(), layer))
                .collect(),
            entry_line: None,
            label: String::new(),
            description: None,
            command: String::new(),
            places: Vec::new(),
            multi: false,
            inputs: Vec::new(),
            confirm: None,
            icon: None,
            layout: ActionLayout::IconLeft,
            shortcut: None,
            shortcut_warning: None,
            enabled: true,
            output: Output::Log,
            timeout: None,
            ai: false,
            detach: false,
            untrusted: false,
        };
        action.apply(entry, layer);
        action
    }

    /// Applies the fields an entry sets; list fields are replaced whole.
    pub(crate) fn apply(&mut self, entry: &ActionEntry, layer: Layer) {
        if layer != Layer::BuiltIn {
            self.entry_line = Some(entry.line);
        }
        for (field, present) in [
            ("label", entry.label.is_some()),
            ("description", entry.description.is_some()),
            ("command", entry.command.is_some()),
            ("places", entry.places.is_some()),
            ("multi", entry.multi.is_some()),
            ("inputs", entry.inputs.is_some()),
            ("confirm", entry.confirm.is_some()),
            ("icon", entry.icon.is_some()),
            ("layout", entry.layout.is_some()),
            (
                "shortcut",
                entry.shortcut.is_some() || entry.shortcut_warning.is_some(),
            ),
            ("enabled", entry.enabled.is_some()),
            ("output", entry.output.is_some()),
            ("timeout", entry.timeout.is_some()),
            ("ai", entry.ai.is_some()),
            ("detach", entry.detach.is_some()),
        ] {
            if present {
                self.field_sources.insert(field.to_owned(), layer);
            }
        }
        if let Some(v) = &entry.label {
            self.label = v.clone();
        }
        if let Some(v) = &entry.description {
            self.description = Some(v.clone());
        }
        if let Some(v) = &entry.command {
            self.command = v.clone();
        }
        if let Some(v) = &entry.places {
            self.places = v.clone();
        }
        if let Some(v) = entry.multi {
            self.multi = v;
        }
        if let Some(v) = &entry.inputs {
            self.inputs = v.clone();
        }
        if let Some(v) = &entry.confirm {
            self.confirm = Some(v.clone());
        }
        if let Some(v) = &entry.icon {
            self.icon = Some(v.clone());
        }
        if let Some(v) = entry.layout {
            self.layout = v;
        }
        if let Some(v) = &entry.shortcut {
            self.shortcut = Some(v.clone());
            self.shortcut_warning = None;
        }
        if let Some(warning) = &entry.shortcut_warning {
            self.shortcut = None;
            self.shortcut_warning = Some(warning.clone());
        }
        if let Some(v) = entry.enabled {
            self.enabled = v;
        }
        if let Some(v) = entry.output {
            self.output = v;
        }
        if let Some(v) = entry.timeout {
            self.timeout = Some(v);
        }
        if let Some(v) = entry.ai {
            self.ai = v;
        }
        if let Some(v) = entry.detach {
            self.detach = v;
        }
    }
}
