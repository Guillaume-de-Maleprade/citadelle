use citadelle_core::{BranchTreeState, load_branch_tree_state, save_branch_tree_state};

#[test]
fn tree_width_is_global_but_shown_and_branch_pins_belong_to_each_repo() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    std::fs::write(&path, r#"{"other":42}"#).unwrap();
    assert_eq!(
        load_branch_tree_state(&path, "a"),
        BranchTreeState::default()
    );
    assert!(BranchTreeState::default().shown);
    let a = BranchTreeState {
        shown: false,
        width: 310.0,
        pins: vec!["refs/heads/main".into()],
    };
    save_branch_tree_state(&path, "a", &a).unwrap();
    let b = load_branch_tree_state(&path, "b");
    assert!(b.shown);
    assert!(b.pins.is_empty());
    assert_eq!(b.width, 310.0);
    save_branch_tree_state(&path, "b", &BranchTreeState { width: 280.0, ..b }).unwrap();
    let reloaded = load_branch_tree_state(&path, "a");
    assert!(!reloaded.shown);
    assert_eq!(reloaded.pins, a.pins);
    assert_eq!(reloaded.width, 280.0);
    let saved: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(saved["other"], 42);
}
