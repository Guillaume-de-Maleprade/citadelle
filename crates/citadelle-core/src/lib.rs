//! The config model: parsing, validation, layer combining, error text, the save
//! procedure, the config change history, repo file trust hashing, and variable
//! resolution and quoting (spec §2). No Tauri, no UI.

mod branch_tree_state;
mod builtins;
mod changes;
mod command_line;
mod entry;
mod error;
mod form;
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
mod trust;

pub use branch_tree_state::{BranchTreeState, load_branch_tree_state, save_branch_tree_state};
pub use builtins::builtins;
pub use changes::{ConfigChange, Writer};
pub use command_line::{CommandLine, CommandLineState, UserPath};
pub use error::{ConfigError, ConfigErrorKind};
pub use form::{
    ActionForm, FieldDiff, FormCheck, FormConfirm, FormInput, FormInputType, PlaceGap, form_block, form_changes,
};
pub use model::{
    Action, ActionEntry, Confirm, Input, InputKind, Layer, LayerFile, Output, Place, Settings,
    SettingsEntry, Theme,
};
pub use parse::parse_layer;
pub use resolve::{
    Context, Greyed, InputFill, InputValue, Part, Preview, Selection, fill_inputs, preview, quote,
    resolve,
};
pub use review::{DiffLine, ReviewAction, TrustReview, line_diff};
pub use save::{SaveError, save_ai_actions, save_theme};
pub use schema::{FieldSchema, InputTypeSchema, PlaceSchema, Schema, schema};
pub use set::ConfigSet;
pub use shortcut::{KeyStroke, shortcut_matches};
pub use state::{
    Layout, RecentRepo, WindowGeometry, ZoneOrientation, forget_repo, load_layout,
    load_recent_repos, load_window_geometry, remember_repo, save_layout, save_window_geometry,
    user_folder,
};
pub use store::{ConfigStore, FieldChange, HistoryEntry, RepoFile, Target, WriteError, Written};
pub use trust::{
    Trust, TrustHistory, hash_repo_file, load_trust_history, save_trust_history,
    update_trust_history,
};
