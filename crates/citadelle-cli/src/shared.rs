//! What the CLI (`actions.rs`) and the MCP tools (`mcp/tools.rs`) share: the
//! JSON text, the write target, the lookup of one action, and the mapping of
//! a core write error. Each front end only formats around these.

use std::path::Path;

use citadelle_core::{Action, ConfigChange, ConfigStore, Target, WriteError, Written};
use serde::Serialize;

use crate::Failure;
use crate::check::{self, Listed};

/// Pretty JSON, as the MCP tools answer it.
pub fn json_text(value: &impl Serialize) -> String {
    serde_json::to_string_pretty(value).expect("the output serializes")
}

/// Pretty JSON and a final newline, as the CLI prints it.
pub fn json_line(value: &impl Serialize) -> String {
    json_text(value) + "\n"
}

/// The user file, or with `repo` the repo file of the repo it names.
pub fn target(repo: Option<&Path>) -> Result<Target, Failure> {
    Ok(match repo {
        None => Target::User,
        Some(path) => Target::Repo(check::repo_file(path)?),
    })
}

/// The effective action `id`, loaded with the repo file of `repo` if given.
pub fn find_action(id: &str, repo: Option<&Path>) -> Result<Listed, Failure> {
    let store = ConfigStore::default();
    let loaded = check::load(&store, repo)?;
    loaded
        .listed(&store)
        .into_iter()
        .find(|listed| listed.action.id == id)
        .ok_or_else(|| Failure::Refused(format!("No action \"{id}\"")))
}

impl From<WriteError> for Failure {
    fn from(error: WriteError) -> Self {
        match error {
            WriteError::Refused(message) => Failure::Refused(message),
            WriteError::BadInput(message) => Failure::BadArgument(message),
        }
    }
}

impl Failure {
    /// The message alone, for a front end without exit codes.
    pub fn into_message(self) -> String {
        match self {
            Failure::Refused(message) | Failure::BadArgument(message) => message,
        }
    }
}

/// `Written` as JSON: the written file, the resulting action and the
/// recorded change. Only an adapter because `citadelle_core::Written` has no
/// `Serialize`; a `#[derive(Serialize)]` on it in core would remove this.
#[derive(Serialize)]
pub struct WrittenJson<'a> {
    file: &'a str,
    action: &'a Option<Action>,
    change: &'a Option<ConfigChange>,
}

impl<'a> From<&'a Written> for WrittenJson<'a> {
    fn from(written: &'a Written) -> Self {
        Self {
            file: &written.file,
            action: &written.action,
            change: &written.change,
        }
    }
}
