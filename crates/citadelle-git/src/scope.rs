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
    /// Every local branch, remote branch and tag, plus HEAD so a detached
    /// HEAD shows too: `git log HEAD --branches --remotes --tags`.
    All,
}

impl HistoryScope {
    /// The `git log` revision arguments for this scope.
    pub(crate) fn revisions(&self) -> Vec<&str> {
        match self {
            HistoryScope::Head => vec!["HEAD"],
            HistoryScope::Branch { name } => vec!["--end-of-options", name],
            HistoryScope::All => vec!["HEAD", "--branches", "--remotes", "--tags"],
        }
    }
}

/// The order of the history list's commits (spec §14).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HistoryOrder {
    /// Git's default order: the flat list, with the graph off.
    #[default]
    Default,
    /// `--topo-order`: children always above their parents and lines of
    /// history kept apart, for the graph.
    Topo,
    /// `--topo-order --first-parent`: the graph with merges collapsed, each
    /// merge hiding the commits its later parents brought in.
    FirstParent,
}

impl HistoryOrder {
    /// The `git log` options for this order.
    pub(crate) fn args(self) -> &'static [&'static str] {
        match self {
            HistoryOrder::Default => &[],
            HistoryOrder::Topo => &["--topo-order"],
            HistoryOrder::FirstParent => &["--topo-order", "--first-parent"],
        }
    }
}
