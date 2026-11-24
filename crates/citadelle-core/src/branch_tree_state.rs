use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, io, path::Path};

/// The branch tree's state for one repo: whether it is shown and its pinned
/// branches are per repo; its width is shared by every repo.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BranchTreeState {
    pub shown: bool,
    pub width: f64,
    pub pins: Vec<String>,
}

impl Default for BranchTreeState {
    fn default() -> Self {
        Self {
            shown: true,
            width: 260.0,
            pins: vec![],
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(default)]
struct RepoTree {
    shown: bool,
    pins: Vec<String>,
}

impl Default for RepoTree {
    fn default() -> Self {
        let BranchTreeState { shown, pins, .. } = BranchTreeState::default();
        Self { shown, pins }
    }
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    width: Option<f64>,
    repos: BTreeMap<String, RepoTree>,
}

pub fn load_branch_tree_state(path: &Path, root: &str) -> BranchTreeState {
    let mut saved: Saved = crate::state::read_key(path, "branchTree")
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    let repo = saved.repos.remove(root).unwrap_or_default();
    BranchTreeState {
        shown: repo.shown,
        width: saved.width.unwrap_or(260.0).clamp(180.0, 600.0),
        pins: repo.pins,
    }
}

pub fn save_branch_tree_state(path: &Path, root: &str, state: &BranchTreeState) -> io::Result<()> {
    crate::state::update_key(path, "branchTree", |previous| {
        let mut saved: Saved = previous
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default();
        saved.width = Some(if state.width.is_finite() {
            state.width.clamp(180.0, 600.0)
        } else {
            260.0
        });
        saved.repos.insert(
            root.into(),
            RepoTree {
                shown: state.shown,
                pins: state.pins.clone(),
            },
        );
        serde_json::to_value(saved).map_err(io::Error::other)
    })
}
