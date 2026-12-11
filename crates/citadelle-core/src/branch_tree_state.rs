use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, io, path::Path};

/// The branch tree's state for one repo: its pinned branches and branch
/// visibility rules (full ref name or pattern to shown) are per repo,
/// its width is shared by every repo, and whether it is shown is shared too
/// unless `[settings] branch_tree_per_repo` makes it per repo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BranchTreeState {
    pub shown: bool,
    pub width: f64,
    pub pins: Vec<String>,
    pub visibility_rules: BTreeMap<String, bool>,
}

/// Twin of TypeScript `DEFAULT_TREE_STATE` (`app/src/app/branch-tree/saved-tree-state.ts`).
impl Default for BranchTreeState {
    fn default() -> Self {
        Self {
            shown: true,
            width: 260.0,
            pins: vec![],
            visibility_rules: BTreeMap::new(),
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct RepoTree {
    shown: bool,
    pins: Vec<String>,
    visibility_rules: BTreeMap<String, bool>,
}

impl Default for RepoTree {
    fn default() -> Self {
        let BranchTreeState {
            shown,
            pins,
            visibility_rules,
            ..
        } = BranchTreeState::default();
        Self {
            shown,
            pins,
            visibility_rules,
        }
    }
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    width: Option<f64>,
    /// The last shown or hidden, in any repo: the window-wide value.
    shown: Option<bool>,
    repos: BTreeMap<String, RepoTree>,
}

/// `root`'s tree state; `per_repo` reads whether it is shown from that repo
/// instead of the window-wide value.
pub fn load_branch_tree_state(path: &Path, root: &str, per_repo: bool) -> BranchTreeState {
    let mut saved: Saved = crate::state::read_key(path, "branchTree")
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    let repo = saved.repos.remove(root).unwrap_or_default();
    BranchTreeState {
        shown: if per_repo {
            repo.shown
        } else {
            saved.shown.unwrap_or(true)
        },
        width: saved.width.unwrap_or(260.0).clamp(180.0, 600.0),
        pins: repo.pins,
        visibility_rules: repo.visibility_rules,
    }
}

pub fn save_branch_tree_state(path: &Path, root: &str, state: &BranchTreeState) -> io::Result<()> {
    update(path, |saved| {
        saved.width = Some(if state.width.is_finite() {
            state.width.clamp(180.0, 600.0)
        } else {
            260.0
        });
        // Both values follow every change, so switching the setting keeps
        // the last state the user saw.
        saved.shown = Some(state.shown);
        let repo = saved.repos.entry(root.into()).or_default();
        repo.shown = state.shown;
        repo.pins = state.pins.clone();
        repo.visibility_rules = state.visibility_rules.clone();
    })
}

fn update(path: &Path, change: impl FnOnce(&mut Saved)) -> io::Result<()> {
    crate::state::update_key(path, "branchTree", |previous| {
        let mut saved: Saved = previous
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default();
        change(&mut saved);
        serde_json::to_value(saved).map_err(io::Error::other)
    })
}
