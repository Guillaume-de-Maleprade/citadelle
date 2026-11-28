use citadelle_core::{GroupColor, SavedGroup, SavedTab, SavedTabs, load_tabs, save_tabs};

#[test]
fn saved_tabs_come_back_and_keep_the_rest_of_app_state() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    std::fs::write(&path, r#"{"recentRepos":["C:/code/a"]}"#).unwrap();
    let tabs = SavedTabs {
        tabs: vec![
            SavedTab {
                path: Some("C:/code/a".to_owned()),
                group: Some(1),
            },
            SavedTab {
                path: Some("C:/code/b".to_owned()),
                group: Some(1),
            },
            SavedTab {
                path: None,
                group: None,
            },
        ],
        groups: vec![SavedGroup {
            id: 1,
            name: "Work".to_owned(),
            color: GroupColor::Cyan,
            collapsed: true,
        }],
        shown: 2,
    };

    save_tabs(&path, &tabs).unwrap();

    assert_eq!(load_tabs(&path), tabs);
    let saved: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(saved["recentRepos"][0], "C:/code/a");
    assert_eq!(saved["tabs"]["groups"][0]["color"], "cyan");
}

#[test]
fn no_tabs_without_a_readable_entry() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    assert_eq!(load_tabs(&path), SavedTabs::default());

    std::fs::write(
        &path,
        r#"{"tabs":{"tabs":[],"groups":[{"id":1,"color":"magenta"}],"shown":0}}"#,
    )
    .unwrap();
    assert_eq!(load_tabs(&path), SavedTabs::default());
}
