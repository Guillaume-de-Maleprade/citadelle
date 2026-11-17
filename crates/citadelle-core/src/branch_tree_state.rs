use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, io, path::Path};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BranchTreeState {
    pub pinned: bool,
    pub width: f64,
    pub pins: Vec<String>,
}

impl Default for BranchTreeState {
    fn default() -> Self {
        Self {
            pinned: false,
            width: 260.0,
            pins: vec![],
        }
    }
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    pinned: bool,
    width: Option<f64>,
    repos: BTreeMap<String, Vec<String>>,
}

pub fn load_branch_tree_state(path: &Path, root: &str) -> BranchTreeState {
    let saved: Saved = crate::state::read_key(path, "branchTree")
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    BranchTreeState {
        pinned: saved.pinned,
        width: saved.width.unwrap_or(260.0).clamp(180.0, 600.0),
        pins: saved.repos.get(root).cloned().unwrap_or_default(),
    }
}

pub fn save_branch_tree_state(path: &Path, root: &str, state: &BranchTreeState) -> io::Result<()> {
    crate::state::update_key(path, "branchTree", |previous| {
        let mut saved: Saved = previous
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default();
        saved.pinned = state.pinned;
        saved.width = Some(if state.width.is_finite() {
            state.width.clamp(180.0, 600.0)
        } else {
            260.0
        });
        saved.repos.insert(root.into(), state.pins.clone());
        serde_json::to_value(saved).map_err(io::Error::other)
    })
}
