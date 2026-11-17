//! The config model: parsing, validation, layer combining, error text, the save
//! procedure, the config change history, repo file trust hashing, and variable
//! resolution and quoting (spec §2). No Tauri, no UI.

mod builtins;
mod error;
mod model;
mod parse;
mod resolve;
mod review;
mod save;
mod set;
mod shortcut;
mod state;
mod trust;

pub use builtins::builtins;
pub use error::{ConfigError, ConfigErrorKind};
pub use model::{
    Action, ActionEntry, Confirm, Input, InputKind, Layer, LayerFile, Output, Place, Settings,
    SettingsEntry, Theme,
};
pub use parse::parse_layer;
pub use resolve::{Context, Greyed, InputFill, InputValue, Selection, fill_inputs, quote, resolve};
pub use review::{DiffLine, ReviewAction, TrustReview, line_diff};
pub use save::{SaveError, save_ai_actions, save_theme};
pub use set::ConfigSet;
pub use shortcut::{KeyStroke, shortcut_matches};
pub use state::{
    Layout, RecentRepo, ZoneOrientation, forget_repo, load_layout, load_recent_repos,
    remember_repo, save_layout,
};
pub use trust::{Trust, TrustHistory, hash_repo_file, load_trust_history, save_trust_history};
