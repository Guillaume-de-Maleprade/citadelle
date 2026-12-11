use citadelle_core::{BranchTreeState, load_branch_tree_state, save_branch_tree_state};

#[test]
fn per_repo_the_tree_width_is_global_but_shown_and_pins_belong_to_each_repo() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    std::fs::write(&path, r#"{"other":42}"#).unwrap();
    assert_eq!(
        load_branch_tree_state(&path, "a", true),
        BranchTreeState::default()
    );
    assert!(BranchTreeState::default().shown);
    let a = BranchTreeState {
        shown: false,
        width: 310.0,
        pins: vec!["refs/heads/main".into()],
        ..BranchTreeState::default()
    };
    save_branch_tree_state(&path, "a", &a).unwrap();
    let b = load_branch_tree_state(&path, "b", true);
    assert!(b.shown);
    assert!(b.pins.is_empty());
    assert_eq!(b.width, 310.0);
    save_branch_tree_state(&path, "b", &BranchTreeState { width: 280.0, ..b }).unwrap();
    let reloaded = load_branch_tree_state(&path, "a", true);
    assert!(!reloaded.shown);
    assert_eq!(reloaded.pins, a.pins);
    assert_eq!(reloaded.width, 280.0);
    let saved: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(saved["other"], 42);
}

#[test]
fn window_wide_the_last_shown_or_hidden_applies_to_every_repo() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    let hidden = BranchTreeState {
        shown: false,
        ..BranchTreeState::default()
    };
    save_branch_tree_state(&path, "a", &hidden).unwrap();

    assert!(!load_branch_tree_state(&path, "b", false).shown);
    assert!(load_branch_tree_state(&path, "b", true).shown);

    save_branch_tree_state(&path, "b", &BranchTreeState::default()).unwrap();
    assert!(load_branch_tree_state(&path, "a", false).shown);
    assert!(!load_branch_tree_state(&path, "a", true).shown);
}

#[test]
fn visibility_rules_belong_to_each_repo_and_survive_a_reload() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    assert!(
        load_branch_tree_state(&path, "a", true)
            .visibility_rules
            .is_empty()
    );
    let a = BranchTreeState {
        visibility_rules: [
            ("refs/heads/topic".to_string(), false),
            ("refs/remotes/origin/x".to_string(), true),
        ]
        .into(),
        ..BranchTreeState::default()
    };
    save_branch_tree_state(&path, "a", &a).unwrap();

    assert!(
        load_branch_tree_state(&path, "b", true)
            .visibility_rules
            .is_empty()
    );
    assert_eq!(
        load_branch_tree_state(&path, "a", false).visibility_rules,
        a.visibility_rules
    );
}
