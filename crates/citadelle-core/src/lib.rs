//! The config model: parsing, validation, layer combining, error text, the save
//! procedure, the config change history, repo file trust hashing, and variable
//! resolution and quoting (spec §2). No Tauri, no UI.

mod admission;
mod branch_tree_state;
mod builtins;
mod changes;
mod editor_fields;
mod entry;
mod error;
mod icons;
mod lock;
mod model;
mod parse;
mod resolve;
mod review;
mod save;
mod schema;
mod set;
mod shortcut;
mod state;
mod store;
mod tabs_state;
mod trust;

pub use admission::{Admitted, Caller, Candidate, Refusal, action_fingerprint, admit};
pub use branch_tree_state::{
    BranchTreeState, load_all_branches, load_branch_tree_state, save_all_branches,
    save_branch_tree_state,
};
pub use builtins::builtins;
pub use changes::{ConfigChange, Writer};
pub use editor_fields::{
    EditorCheck, EditorConfirm, EditorFields, EditorInput, EditorInputType, FieldDiff, PlaceGap,
    fields_block, fields_changes,
};
pub use error::{ConfigError, ConfigErrorKind};
pub use icons::{Lucide, list_icons, lucide};
pub use model::{
    Action, ActionEntry, ActionLayout, Confirm, GraphGlow, GraphWidth, Input, InputKind, Layer,
    LayerFile, Output, Place, Settings, SettingsEntry, Theme, TimeFormat,
};
pub use parse::parse_layer;
pub use resolve::{
    Context, Greyed, InputFill, InputValue, Part, Preview, Selection, fill_inputs, preview, quote,
    resolve,
};
pub use review::{DiffLine, ReviewAction, TrustReview, line_diff};
pub use save::{
    SaveError, save_ai_actions, save_branch_tree_per_repo, save_collapse_merges, save_graph,
    save_graph_glow, save_graph_width, save_group_worktree_tabs, save_theme, save_time_format,
};
pub use schema::{FieldSchema, InputTypeSchema, LucideSchema, PlaceSchema, Schema, schema};
pub use set::ConfigSet;
pub use shortcut::{KeyStroke, shortcut_matches};
pub use state::{
    AppWindow, DiffView, Layout, RecentRepo, SnippetPrefs, WindowGeometry, forget_repo,
    load_layout, load_recent_repos, load_snippet_prefs, load_window_geometry, remember_repo,
    save_layout, save_window_geometry, update_snippet_prefs, user_folder,
};
pub use store::{
    ConfigChangeView, ConfigStore, FieldChange, RepoFile, Target, WriteError, Written,
};
pub use tabs_state::{GroupColor, SavedGroup, SavedTab, SavedTabs, load_tabs, save_tabs};
pub use trust::{
    Trust, TrustHistory, hash_repo_file, load_trust_history, save_trust_history,
    update_trust_history,
};
