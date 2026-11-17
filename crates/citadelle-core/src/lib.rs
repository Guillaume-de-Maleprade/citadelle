//! The config model: parsing, validation, layer combining, error text, the save
//! procedure, the config change history, repo file trust hashing, and variable
//! resolution and quoting (spec §2). No Tauri, no UI.

mod error;
mod model;
mod parse;
mod resolve;
mod save;
mod set;
mod shortcut;

pub use error::{ConfigError, ConfigErrorKind};
pub use model::{
    Action, ActionEntry, Confirm, Input, InputKind, Layer, LayerFile, Output, Place, Settings,
    SettingsEntry, Theme,
};
pub use parse::parse_layer;
pub use resolve::{Context, Greyed, Selection, quote, resolve};
pub use save::{SaveError, save_theme};
pub use set::ConfigSet;

/// The built-in actions (spec §7), in shipped order. Slice 10 fills it.
pub fn builtins() -> Vec<Action> {
    Vec::new()
}
