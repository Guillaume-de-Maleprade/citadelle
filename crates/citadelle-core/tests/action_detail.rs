use citadelle_core::{ConfigSet, Layer, Trust};

#[test]
fn detail_tracks_each_effective_fields_layer_and_last_applied_entry_line() {
    let mut set = ConfigSet::new();
    set.load_user(
        "user.toml",
        Some("# user\n[[action]]\nid = 'builtin.push'\nlabel = 'Publish'\nenabled = false\n"),
    )
    .unwrap();
    set.load_repo(
        "repo.toml",
        Some("\n\n[[action]]\nid = 'builtin.push'\nplaces = []\nai = true\n"),
        Trust::Trusted,
    )
    .unwrap();
    let action = set
        .actions()
        .into_iter()
        .find(|a| a.id == "builtin.push")
        .unwrap();
    assert_eq!(action.field_sources["command"], Layer::BuiltIn);
    assert_eq!(action.field_sources["label"], Layer::User);
    assert_eq!(action.field_sources["enabled"], Layer::User);
    assert_eq!(action.field_sources["places"], Layer::Repo);
    assert_eq!(action.field_sources["ai"], Layer::Repo);
    assert_eq!(action.field_sources.len(), 16);
    assert_eq!(action.entry_line, Some(3));
    assert!(!action.enabled);
    assert!(action.places.is_empty());
}
