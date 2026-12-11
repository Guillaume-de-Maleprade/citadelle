//! The shared save procedure on real files (spec §5.4).

use citadelle_core::USER_FOLDER_NAME;
use std::fmt::Debug;
use std::fs;

use citadelle_core::{
    ConfigSet, GraphGlow, GraphWidth, HistoryStyle, SaveError, Settings, SettingsEntry, Theme,
    TimeFormat, save_settings,
};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

/// The entry the frontend sends as `partial`, camelCase keys.
fn entry(partial: Value) -> SettingsEntry {
    serde_json::from_value(partial).unwrap()
}

fn theme(theme: Theme) -> SettingsEntry {
    SettingsEntry {
        theme: Some(theme),
        ..SettingsEntry::default()
    }
}

/// A value of `key` other than `default`: the other bool, or another name
/// serde lists for the key's choice.
fn other_value(key: &str, default: &Value) -> Value {
    match default {
        Value::Bool(enabled) => Value::Bool(!enabled),
        Value::String(current) => {
            // An unknown name makes serde list the names it accepts, in backticks.
            let error = serde_json::from_value::<SettingsEntry>(json!({ key: "" }))
                .unwrap_err()
                .to_string();
            let name = error
                .split('`')
                .skip(1)
                .step_by(2)
                .find(|name| !name.is_empty() && name != current)
                .unwrap_or_else(|| panic!("{key}: no other choice in {error}"));
            Value::String(name.to_owned())
        }
        other => panic!("{key}: no test value for {other}"),
    }
}

#[test]
fn every_setting_saves_and_loads_back() {
    let defaults = serde_json::to_value(Settings::default()).unwrap();
    let mut all = defaults.clone();
    for (key, default) in defaults.as_object().unwrap() {
        let changed = other_value(key, default);
        all[key] = changed.clone();
        let mut expected = defaults.clone();
        expected[key] = changed.clone();
        assert_eq!(saved_and_loaded(json!({ key: changed })), expected, "{key}");
    }
    assert_eq!(saved_and_loaded(all.clone()), all);
}

/// The effective settings after saving `partial` to a new user file.
fn saved_and_loaded(partial: Value) -> Value {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    save_settings(&path, entry(partial)).unwrap();
    let mut set = ConfigSet::with_builtins(Vec::new());
    set.load_user("config.toml", Some(&fs::read_to_string(&path).unwrap()))
        .unwrap();
    serde_json::to_value(set.settings()).unwrap()
}

#[test]
fn choice_names_match_what_the_file_writes() {
    fn check<T: Copy + Debug + PartialEq + Serialize + DeserializeOwned>(
        all: &[T],
        name: fn(T) -> &'static str,
    ) {
        for &value in all {
            assert_eq!(serde_json::to_value(value).unwrap(), json!(name(value)));
            assert_eq!(
                serde_json::from_value::<T>(json!(name(value))).unwrap(),
                value
            );
        }
    }
    check(&Theme::ALL, Theme::as_str);
    check(&TimeFormat::ALL, TimeFormat::as_str);
    check(&GraphWidth::ALL, GraphWidth::as_str);
    check(&HistoryStyle::ALL, HistoryStyle::as_str);
    check(&GraphGlow::ALL, GraphGlow::as_str);
}

#[test]
fn refuses_an_unknown_or_snake_case_key_from_the_frontend() {
    assert!(serde_json::from_value::<SettingsEntry>(json!({ "grafGlow": "hover" })).is_err());
    assert!(serde_json::from_value::<SettingsEntry>(json!({ "graph_glow": "hover" })).is_err());
    assert!(serde_json::from_value::<SettingsEntry>(json!({ "graphGlow": "pink" })).is_err());
}

#[test]
fn an_empty_entry_writes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");

    save_settings(&path, SettingsEntry::default()).unwrap();

    assert!(!path.exists());
}

#[test]
fn refuses_broken_settings_even_when_the_write_would_fix_the_error() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    let broken = "[settings]\ntheme = 'pink'\n";
    fs::write(&path, broken).unwrap();
    assert!(save_settings(&path, theme(Theme::Light)).is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), broken);
    let broken = "[settings]\nai_actions = 'yes'\n";
    fs::write(&path, broken).unwrap();
    assert!(save_settings(&path, entry(json!({ "aiActions": true }))).is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), broken);
}

#[test]
fn sets_keys_keeping_comments_order_and_actions() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    let before = "# my config\n[settings]\n# dark at night\ntheme = \"dark\"\nai_actions = false\n\n[[action]]\nid = \"a\" # keep me\nlabel = \"A\"\ncommand = \"x\"\n";
    fs::write(&path, before).unwrap();

    save_settings(&path, entry(json!({ "theme": "light", "aiActions": true }))).unwrap();

    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        before
            .replace("theme = \"dark\"", "theme = \"light\"")
            .replace("ai_actions = false", "ai_actions = true")
    );
    assert!(!dir.path().join("config.toml.lock").exists());
}

#[test]
fn adds_a_new_key_after_the_others() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    fs::write(&path, "[settings]\ntheme = \"light\"\n").unwrap();
    save_settings(&path, entry(json!({ "graphWidth": "fixed" }))).unwrap();
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        "[settings]\ntheme = \"light\"\ngraph_width = \"fixed\"\n"
    );
}

#[test]
fn creates_the_file_and_its_folder_when_missing() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(USER_FOLDER_NAME).join("config.toml");

    save_settings(&path, theme(Theme::Light)).unwrap();

    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        "[settings]\ntheme = \"light\"\n"
    );
}

#[test]
fn never_writes_over_a_file_that_would_not_load() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    let broken = "[settings]\ntheme = \"dark\"\nmystery = 1\n";
    fs::write(&path, broken).unwrap();

    let error = save_settings(&path, theme(Theme::Light)).unwrap_err();

    assert!(matches!(error, SaveError::Invalid(_)));
    assert!(
        error
            .to_string()
            .ends_with(":3: settings: unknown key \"mystery\"")
    );
    assert_eq!(fs::read_to_string(&path).unwrap(), broken);
}

#[test]
fn fails_when_another_process_holds_the_lock() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    fs::write(dir.path().join("config.toml.lock"), "").unwrap();

    let error = save_settings(&path, theme(Theme::Light)).unwrap_err();

    assert_eq!(
        error.to_string(),
        format!("Another Citadelle process is saving {}", path.display())
    );
    assert!(!path.exists());
}
