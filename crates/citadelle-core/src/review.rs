//! The trust review (spec §8): what the dialog shows of a repo file before
//! the user trusts or ignores it.

use serde::Serialize;

/// One action of the repo file as the review shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewAction {
    pub id: String,
    pub label: String,
    /// The full command, inherited from the lower layer when not overridden.
    /// `None` when an override's target has since been removed.
    pub command: Option<String>,
    /// It changes an action of a lower layer.
    pub is_override: bool,
}

/// One line of the diff against the latest trusted version.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind", content = "text")]
pub enum DiffLine {
    Same(String),
    Removed(String),
    Added(String),
}

/// The review of the repo file version in effect.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrustReview {
    pub actions: Vec<ReviewAction>,
    /// Against the latest trusted version, when there is one.
    pub diff: Option<Vec<DiffLine>>,
}

/// A line diff of `old` to `new` (longest common subsequence; repo files
/// are small). Removed lines come before the added lines that replace them.
pub fn line_diff(old: &str, new: &str) -> Vec<DiffLine> {
    let old: Vec<&str> = old.lines().collect();
    let new: Vec<&str> = new.lines().collect();
    // common[i][j]: the LCS length of old[i..] and new[j..].
    let mut common = vec![vec![0usize; new.len() + 1]; old.len() + 1];
    for i in (0..old.len()).rev() {
        for j in (0..new.len()).rev() {
            common[i][j] = if old[i] == new[j] {
                common[i + 1][j + 1] + 1
            } else {
                common[i + 1][j].max(common[i][j + 1])
            };
        }
    }
    let (mut i, mut j) = (0, 0);
    let mut diff = Vec::new();
    while i < old.len() || j < new.len() {
        if i < old.len() && j < new.len() && old[i] == new[j] {
            diff.push(DiffLine::Same(old[i].to_owned()));
            i += 1;
            j += 1;
        } else if i < old.len() && (j == new.len() || common[i + 1][j] >= common[i][j + 1]) {
            diff.push(DiffLine::Removed(old[i].to_owned()));
            i += 1;
        } else {
            diff.push(DiffLine::Added(new[j].to_owned()));
            j += 1;
        }
    }
    diff
}
