use std::collections::BTreeMap;

use citadelle_core::{DiffView, Layout, ZoneOrientation, load_layout, save_layout};

#[test]
fn window_geometry_roundtrips_without_changing_other_app_state() {
    use citadelle_core::{WindowGeometry, load_window_geometry, save_window_geometry};

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    assert_eq!(load_window_geometry(&path), None);
    std::fs::write(
        &path,
        r#"{"recentRepos":["C:/code/a"],"trust":{"known":true},"branchTree":{"pinned":true}}"#,
    )
    .unwrap();
    let geometry = WindowGeometry {
        x: -1200,
        y: 80,
        width: 1100,
        height: 740,
    };
    save_window_geometry(&path, &geometry).unwrap();
    save_layout(&path, &Layout::default()).unwrap();
    assert_eq!(load_window_geometry(&path), Some(geometry));
    let saved: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(saved["recentRepos"][0], "C:/code/a");
    assert_eq!(saved["trust"]["known"], true);
    assert_eq!(saved["branchTree"]["pinned"], true);
    assert_eq!(load_layout(&path), Layout::default());
}

#[test]
fn a_missing_or_broken_state_file_gives_the_default_layout() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");

    assert_eq!(load_layout(&path), Layout::default());
    assert_eq!(Layout::default().zone_orientation, ZoneOrientation::Stacked);
    assert_eq!(Layout::default().diff_view, DiffView::Split);
    assert!(!Layout::default().wrap_lines);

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
        diff_view: DiffView::Unified,
        wrap_lines: true,
    };

    save_layout(&path, &layout).unwrap();

    assert_eq!(load_layout(&path), layout);
    let saved: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(saved["recentRepos"][0], "C:/code/a");
    assert_eq!(saved["layout"]["zoneOrientation"], "stacked");
    assert_eq!(saved["layout"]["diffView"], "unified");
    assert_eq!(saved["layout"]["wrapLines"], true);
}
