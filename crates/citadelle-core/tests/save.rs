//! The shared save procedure on real files (spec §5.4).

use std::fs;

use citadelle_core::{SaveError, Theme, save_theme};

#[test]
fn refuses_broken_settings_even_when_the_write_would_fix_the_error() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    let broken = "[settings]\ntheme = 'pink'\n";
    fs::write(&path, broken).unwrap();
    assert!(save_theme(&path, Theme::Light).is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), broken);
    let broken = "[settings]\nai_actions = 'yes'\n";
    fs::write(&path, broken).unwrap();
    assert!(citadelle_core::save_ai_actions(&path, true).is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), broken);
}

#[test]
fn saves_ai_actions_without_changing_actions_comments_or_theme() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    let before = "# keep\n[settings]\ntheme = \"light\"\nai_actions = false\n\n[[action]]\nid = \"a\"\nlabel = \"A\"\ncommand = \"x\"\n";
    fs::write(&path, before).unwrap();
    citadelle_core::save_ai_actions(&path, true).unwrap();
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        before.replace("ai_actions = false", "ai_actions = true")
    );
}

#[test]
fn sets_the_theme_keeping_comments_and_order() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    let before = "# my config\n[settings]\n# dark at night\ntheme = \"dark\"\nai_actions = true\n\n[[action]]\nid = \"a\" # keep me\nlabel = \"A\"\ncommand = \"x\"\n";
    fs::write(&path, before).unwrap();

    save_theme(&path, Theme::Light).unwrap();

    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        before.replace("theme = \"dark\"", "theme = \"light\"")
    );
    assert!(!dir.path().join("config.toml.lock").exists());
}

#[test]
fn creates_the_file_and_its_folder_when_missing() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("Citadelle").join("config.toml");

    save_theme(&path, Theme::Light).unwrap();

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

    let error = save_theme(&path, Theme::Light).unwrap_err();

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

    let error = save_theme(&path, Theme::Light).unwrap_err();

    assert_eq!(
        error.to_string(),
        format!("Another Citadelle process is saving {}", path.display())
    );
    assert!(!path.exists());
}

#[test]
fn saves_the_time_format_next_to_the_other_settings() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    fs::write(&path, "[settings]\ntheme = \"light\"\n").unwrap();
    citadelle_core::save_time_format(&path, citadelle_core::TimeFormat::H24).unwrap();
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        "[settings]\ntheme = \"light\"\ntime_format = \"24h\"\n"
    );
}

#[test]
fn saves_the_graph_switch_and_its_width() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    fs::write(
        &path,
        "[settings]
theme = \"light\"
",
    )
    .unwrap();
    citadelle_core::save_graph(&path, false).unwrap();
    citadelle_core::save_graph_width(&path, citadelle_core::GraphWidth::Fixed).unwrap();
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        "[settings]
theme = \"light\"
graph = false
graph_width = \"fixed\"
"
    );
}

#[test]
fn saves_the_merge_collapse_switch() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    fs::write(&path, "[settings]\ngraph = true\n").unwrap();
    citadelle_core::save_collapse_merges(&path, false).unwrap();
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        "[settings]\ngraph = true\ncollapse_merges = false\n"
    );
}

#[test]
fn saves_the_graph_glow() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    fs::write(&path, "[settings]\ngraph = true\n").unwrap();
    citadelle_core::save_graph_glow(&path, citadelle_core::GraphGlow::Hover).unwrap();
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        "[settings]\ngraph = true\ngraph_glow = \"hover\"\n"
    );
}

#[test]
fn saves_the_system_theme() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("config.toml");
    fs::write(&path, "[settings]\ntheme = \"dark\"\n").unwrap();

    save_theme(&path, Theme::System).unwrap();

    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        "[settings]\ntheme = \"system\"\n"
    );
}
