//! The history scope: the one value the history list is built from (spec §14).

use serde::{Deserialize, Serialize};

/// Which commits the history list shows: HEAD, always, plus the tips of
/// the refs the visibility resolver leaves on (spec §14). A new scope is a
/// new value, not a new view.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryScope {
    /// Full ref names, such as `refs/heads/main`, shown next to HEAD.
    pub tips: Vec<String>,
}

impl HistoryScope {
    /// The scope of HEAD and these tips.
    pub fn of<T: Into<String>>(tips: impl IntoIterator<Item = T>) -> HistoryScope {
        HistoryScope {
            tips: tips.into_iter().map(Into::into).collect(),
        }
    }

    /// The `git log` revision arguments for this scope: HEAD first, so a
    /// detached HEAD shows and starts the first lane, then the tips, never
    /// read as options. A tip deleted since it was resolved is skipped.
    pub(crate) fn revisions(&self) -> Vec<&str> {
        ["--ignore-missing", "HEAD", "--end-of-options"]
            .into_iter()
            .chain(self.tips.iter().map(String::as_str))
            .collect()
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
    /// history kept apart. The app never asks for it; the `open_bench`
    /// example times it.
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
