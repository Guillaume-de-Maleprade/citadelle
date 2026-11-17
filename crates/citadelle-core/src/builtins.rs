//! The built-in layer (spec §5.1, §7): compiled in as TOML and read by the
//! same loader as the user file, so it follows the same rules.

use crate::model::{Action, Layer};
use crate::parse::parse_layer;

const BUILTINS: &str = include_str!("builtins.toml");

/// The built-in actions (spec §7), in shipped order, ids prefixed `builtin.`.
pub fn builtins() -> Vec<Action> {
    let file = parse_layer("builtins.toml", BUILTINS, Layer::User, &[])
        .unwrap_or_else(|error| panic!("the built-in actions don't load: {error}"));
    file.actions
        .iter()
        .map(|entry| {
            let mut action = Action::new(entry, Layer::BuiltIn);
            action.id = format!("builtin.{}", entry.id);
            action
        })
        .collect()
}
