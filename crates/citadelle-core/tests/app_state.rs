use std::collections::BTreeMap;

use citadelle_core::{Layout, ZoneOrientation, load_layout, save_layout};

#[test]
fn a_missing_or_broken_state_file_gives_the_default_layout() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");

    assert_eq!(load_layout(&path), Layout::default());
    assert_eq!(
        Layout::default().zone_orientation,
        ZoneOrientation::SideBySide
    );

    std::fs::write(&path, "{ not json").unwrap();
    assert_eq!(load_layout(&path), Layout::default());
}

#[test]
fn saving_the_layout_keeps_the_rest_of_app_state() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Citadelle").join("state.json");
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, r#"{"recentRepos":["C:/code/a"]}"#).unwrap();
    let layout = Layout {
        dividers: BTreeMap::from([("history".to_owned(), 0.4), ("zones".to_owned(), 0.55)]),
        zone_orientation: ZoneOrientation::Stacked,
    };

    save_layout(&path, &layout).unwrap();

    assert_eq!(load_layout(&path), layout);
    let saved: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(saved["recentRepos"][0], "C:/code/a");
    assert_eq!(saved["layout"]["zoneOrientation"], "stacked");
}
