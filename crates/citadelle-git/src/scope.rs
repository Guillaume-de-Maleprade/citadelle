//! The history scope: the one value the history list is built from (spec §14).

use serde::{Deserialize, Serialize};

/// Which commits the history list shows. It goes straight into the `git log`
/// revision argument; a new scope (one branch, all refs) is a new variant, not
/// a new view.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum HistoryScope {
    /// The current branch's history: `git log HEAD`.
    #[default]
    Head,
    Branch {
        name: String,
    },
}

impl HistoryScope {
    /// The `git log` revision arguments for this scope.
    pub(crate) fn revisions(&self) -> Vec<&str> {
        match self {
            HistoryScope::Head => vec!["HEAD"],
            HistoryScope::Branch { name } => vec!["--end-of-options", name],
        }
    }
}
