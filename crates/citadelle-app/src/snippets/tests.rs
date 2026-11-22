use super::*;
use std::fs;
use tauri::Listener;

/// A snippets folder and app state in a fresh temporary folder.
struct Setup {
    dir: tempfile::TempDir,
}

impl Setup {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("snippets")).unwrap();
        Self { dir }
    }

    fn folder(&self) -> PathBuf {
        self.dir.path().join("snippets")
    }

    fn state(&self) -> PathBuf {
        self.dir.path().join("state.json")
    }

    fn write(&self, name: &str, css: &str) {
        fs::write(self.folder().join(name), css).unwrap();
    }

    fn snippets(&self, bypassed: bool) -> Snippets {
        Snippets::new(self.folder(), self.state(), bypassed)
    }
}

fn listed(view: &SnippetsView) -> Vec<(&str, bool)> {
    view.snippets
        .iter()
        .map(|snippet| (snippet.name.as_str(), snippet.enabled))
        .collect()
}

fn applied(view: &SnippetsView) -> Vec<&str> {
    view.applied
        .iter()
        .map(|snippet| snippet.name.as_str())
        .collect()
}

#[test]
fn discovery_lists_top_level_css_files_alphabetically_and_disabled() {
    let setup = Setup::new();
    setup.write("b.css", "body { color: red; }");
    setup.write("A.CSS", "body { color: blue; }");
    setup.write("notes.txt", "not css");
    fs::create_dir(setup.folder().join("nested")).unwrap();
    fs::write(setup.folder().join("nested").join("deep.css"), "a {}").unwrap();
    fs::create_dir(setup.folder().join("folder.css")).unwrap();

    let view = setup.snippets(false).load();

    assert_eq!(listed(&view), [("A.CSS", false), ("b.css", false)]);
    assert!(view.applied.is_empty());
    assert!(!view.bypassed);
    assert!(view.errors.is_empty());
}

#[test]
fn activation_applies_in_alphabetical_order_survives_restart_and_disabling_removes_styling() {
    let setup = Setup::new();
    setup.write("b.css", "body { color: red; }");
    setup.write("a.css", ":root[data-theme='light'] { --bg: white; }");
    setup.write("c.css", "body { font-family: 'Fira Code'; }");
    let app = tauri::test::mock_app();
    let (sent, changed) = std::sync::mpsc::channel();
    app.listen_any(CHANGED_EVENT, move |event| {
        let _ = sent.send(event.payload().to_owned());
    });
    let snippets = setup.snippets(false);
    snippets.load();

    snippets.set_enabled(app.handle(), "b.css", true).unwrap();
    snippets.set_enabled(app.handle(), "a.css", true).unwrap();

    let sent = changed
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    assert!(sent.contains("b.css"));
    let view = snippets.view();
    assert_eq!(
        listed(&view),
        [("a.css", true), ("b.css", true), ("c.css", false)]
    );
    assert_eq!(applied(&view), ["a.css", "b.css"]);
    assert_eq!(
        view.applied[0].css,
        ":root[data-theme='light'] { --bg: white; }"
    );

    // A restart keeps the choices.
    let view = setup.snippets(false).load();
    assert_eq!(applied(&view), ["a.css", "b.css"]);

    snippets.set_enabled(app.handle(), "a.css", false).unwrap();
    assert_eq!(applied(&snippets.view()), ["b.css"]);
    assert_eq!(applied(&setup.snippets(false).load()), ["b.css"]);
    assert!(
        snippets
            .set_enabled(app.handle(), "missing.css", true)
            .is_err()
    );
}

#[test]
fn a_bypassed_launch_applies_nothing_and_keeps_the_saved_choices() {
    let setup = Setup::new();
    setup.write("a.css", "body { color: red; }");
    let app = tauri::test::mock_app();
    let snippets = setup.snippets(false);
    snippets.load();
    snippets.set_enabled(app.handle(), "a.css", true).unwrap();
    let saved = fs::read_to_string(setup.state()).unwrap();

    let view = setup.snippets(true).load();

    assert!(view.bypassed);
    assert!(view.applied.is_empty());
    assert_eq!(listed(&view), [("a.css", true)]);
    assert_eq!(fs::read_to_string(setup.state()).unwrap(), saved);
    // The next ordinary launch applies the saved choices again.
    let view = setup.snippets(false).load();
    assert!(!view.bypassed);
    assert_eq!(applied(&view), ["a.css"]);
}

#[cfg(windows)]
#[test]
fn an_unreadable_snippet_at_startup_reports_its_error_and_others_still_apply() {
    use std::os::windows::fs::OpenOptionsExt;
    let setup = Setup::new();
    setup.write("a.css", "body { color: red; }");
    setup.write("b.css", "body { color: blue; }");
    let app = tauri::test::mock_app();
    let snippets = setup.snippets(false);
    snippets.load();
    snippets.set_enabled(app.handle(), "a.css", true).unwrap();
    snippets.set_enabled(app.handle(), "b.css", true).unwrap();
    // Held open with no sharing: nobody else can read it.
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(setup.folder().join("a.css"))
        .unwrap();

    let view = setup.snippets(false).load();

    assert_eq!(applied(&view), ["b.css"]);
    assert_eq!(view.errors.len(), 1);
    assert!(view.errors[0].file.ends_with("a.css"));
    assert!(view.errors[0].message.contains("a.css"));
    drop(held);
    let view = setup.snippets(false).load();
    assert_eq!(applied(&view), ["a.css", "b.css"]);
    assert!(view.errors.is_empty());
}

const RESOURCES: &str = r#"@import url("https://example.com/remote.css");
@import 'local.css';
body { color: rgb(1, 2, 3); background: url(https://example.com/remote.png); }
.logo { background-image: image-set("set.png" 1x); border: 1px solid red; }
:root { --icon: url(data:image/png;base64,AAAA); --gap: 4px; }
.x { cursor: u\72l(escaped.cur), auto; width: 10px }
@font-face { font-family: Mine; src: url(font.woff2); }
@font-face { font-family: Local; src: local("Fira Code"); }
@media (min-width: 1px) { .y { list-style: url('nested.png'); display: none; } }
.broken { color: ; padding: 2px; }
.nest { & .inner { mask: src("mask.svg"); gap: 5px; } }
.after { margin: 3px; }
"#;

#[test]
fn imports_and_resource_loading_are_ignored_while_the_rest_applies() {
    let setup = Setup::new();
    setup.write("a.css", RESOURCES);
    let app = tauri::test::mock_app();
    let snippets = setup.snippets(false);
    snippets.load();
    snippets.set_enabled(app.handle(), "a.css", true).unwrap();

    let css = snippets.view().applied[0].css.clone();

    for gone in [
        "@import",
        "url",
        "image-set",
        "src(",
        "example.com",
        "local.css",
        "set.png",
        "data:",
        "escaped.cur",
        "font.woff2",
        "nested.png",
        "mask.svg",
    ] {
        assert!(!css.contains(gone), "{gone} is still in:\n{css}");
    }
    for kept in [
        "color: rgb(1, 2, 3);",
        "border: 1px solid red;",
        "--gap: 4px;",
        "width: 10px",
        "font-family: Mine;",
        "src: local(\"Fira Code\");",
        "@media (min-width: 1px) { .y {",
        "display: none;",
        "padding: 2px;",
        "& .inner {",
        "gap: 5px;",
        ".after { margin: 3px; }",
    ] {
        assert!(css.contains(kept), "{kept} is missing from:\n{css}");
    }
}

#[test]
fn the_policy_names_each_ignored_construct_with_its_position() {
    let filtered = policy::filter_resources(RESOURCES);
    let ignored: Vec<(u32, &str)> = filtered
        .ignored
        .iter()
        .map(|ignored| (ignored.line, ignored.construct.as_str()))
        .collect();
    assert_eq!(
        ignored,
        [
            (1, "@import"),
            (2, "@import"),
            (3, "url()"),
            (4, "image-set()"),
            (5, "url()"),
            (6, "url()"),
            (7, "url()"),
            (9, "url()"),
            (11, "src()"),
        ]
    );
    assert_eq!(filtered.ignored[2].column, 29);
}

#[test]
fn choices_follow_filenames_and_keep_unrelated_app_state() {
    let setup = Setup::new();
    fs::write(setup.state(), r#"{"recentRepos":["C:/repo"]}"#).unwrap();
    setup.write("old.css", "a { color: red; }");
    let app = tauri::test::mock_app();
    let snippets = setup.snippets(false);
    snippets.load();
    snippets.set_enabled(app.handle(), "old.css", true).unwrap();
    fs::rename(
        setup.folder().join("old.css"),
        setup.folder().join("new.css"),
    )
    .unwrap();

    // A renamed file is a new, disabled snippet.
    let view = setup.snippets(false).load();
    assert_eq!(listed(&view), [("new.css", false)]);
    assert!(view.applied.is_empty());

    // The missing name keeps its choice for when it comes back.
    fs::rename(
        setup.folder().join("new.css"),
        setup.folder().join("old.css"),
    )
    .unwrap();
    assert_eq!(applied(&setup.snippets(false).load()), ["old.css"]);
    let state = fs::read_to_string(setup.state()).unwrap();
    assert!(state.contains("C:/repo"));
}

#[test]
fn suspending_removes_all_styling_survives_restart_and_resuming_restores_the_choices() {
    let setup = Setup::new();
    setup.write("a.css", "body { color: red; }");
    setup.write("b.css", "body { color: blue; }");
    setup.write("c.css", "body { color: green; }");
    let app = tauri::test::mock_app();
    let (sent, changed) = std::sync::mpsc::channel();
    app.listen_any(CHANGED_EVENT, move |event| {
        let _ = sent.send(event.payload().to_owned());
    });
    let snippets = setup.snippets(false);
    snippets.load();
    snippets.set_enabled(app.handle(), "a.css", true).unwrap();
    snippets.set_enabled(app.handle(), "c.css", true).unwrap();
    while changed.try_recv().is_ok() {}

    snippets.set_suspended(app.handle(), true).unwrap();

    let sent = changed
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    assert!(sent.contains("\"suspended\":true"));
    let view = snippets.view();
    assert!(view.suspended);
    assert!(view.applied.is_empty());
    assert_eq!(
        listed(&view),
        [("a.css", true), ("b.css", false), ("c.css", true)]
    );

    // A restart stays suspended with the choices intact.
    let view = setup.snippets(false).load();
    assert!(view.suspended);
    assert!(view.applied.is_empty());
    assert_eq!(
        listed(&view),
        [("a.css", true), ("b.css", false), ("c.css", true)]
    );

    // Resuming applies what is there now, in order.
    setup.write("a.css", "body { color: orange; }");
    let restarted = setup.snippets(false);
    restarted.load();
    restarted.set_suspended(app.handle(), false).unwrap();
    let view = restarted.view();
    assert!(!view.suspended);
    assert_eq!(applied(&view), ["a.css", "c.css"]);
    assert_eq!(view.applied[0].css, "body { color: orange; }");
    assert!(!setup.snippets(false).load().suspended);
}

#[test]
fn the_startup_bypass_never_overwrites_the_suspension_and_works_alongside_it() {
    let setup = Setup::new();
    setup.write("a.css", "body { color: red; }");
    let app = tauri::test::mock_app();
    let snippets = setup.snippets(false);
    snippets.load();
    snippets.set_enabled(app.handle(), "a.css", true).unwrap();
    snippets.set_suspended(app.handle(), true).unwrap();
    let saved = fs::read_to_string(setup.state()).unwrap();

    let view = setup.snippets(true).load();

    assert!(view.bypassed);
    assert!(view.suspended);
    assert!(view.applied.is_empty());
    assert_eq!(fs::read_to_string(setup.state()).unwrap(), saved);

    // Resuming in a bypassed session saves the choice but applies nothing.
    let bypassed = setup.snippets(true);
    bypassed.load();
    bypassed.set_suspended(app.handle(), false).unwrap();
    assert!(bypassed.view().applied.is_empty());
    // The next ordinary launch observes the saved preferences.
    let view = setup.snippets(false).load();
    assert!(!view.suspended);
    assert_eq!(applied(&view), ["a.css"]);
}

#[test]
fn a_bypassed_launch_ignores_file_updates_and_keeps_the_saved_preferences() {
    let setup = Setup::new();
    setup.write("a.css", "body { color: red; }");
    let app = tauri::test::mock_app();
    let snippets = setup.snippets(false);
    snippets.load();
    snippets.set_enabled(app.handle(), "a.css", true).unwrap();
    let saved = fs::read_to_string(setup.state()).unwrap();

    let bypassed = setup.snippets(true);
    bypassed.load();
    setup.write("a.css", "body { color: blue; }");
    setup.write("b.css", "body { color: green; }");
    let view = bypassed.load();

    assert!(view.applied.is_empty());
    assert!(view.errors.is_empty());
    assert_eq!(listed(&view), [("a.css", true), ("b.css", false)]);
    assert_eq!(fs::read_to_string(setup.state()).unwrap(), saved);
}

#[cfg(windows)]
#[test]
fn while_suspended_file_updates_and_the_read_error_fallback_apply_nothing() {
    use std::os::windows::fs::OpenOptionsExt;
    let setup = Setup::new();
    setup.write("a.css", "body { color: red; }");
    let app = tauri::test::mock_app();
    let snippets = setup.snippets(false);
    snippets.load();
    snippets.set_enabled(app.handle(), "a.css", true).unwrap();
    assert_eq!(applied(&snippets.view()), ["a.css"]);
    snippets.set_suspended(app.handle(), true).unwrap();

    // An update on disk while suspended.
    setup.write("a.css", "body { color: blue; }");
    let view = snippets.load();
    assert!(view.applied.is_empty());

    // The file becomes unreadable: no last version comes back.
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(setup.folder().join("a.css"))
        .unwrap();
    let view = snippets.load();
    assert!(view.applied.is_empty());
    assert!(view.errors.is_empty());

    // Resuming while it is still unreadable has no stale version to fall back on.
    snippets.set_suspended(app.handle(), false).unwrap();
    let view = snippets.view();
    assert!(view.applied.is_empty());
    assert_eq!(view.errors.len(), 1);
    drop(held);
    let view = snippets.load();
    assert_eq!(applied(&view), ["a.css"]);
    assert_eq!(view.applied[0].css, "body { color: blue; }");
}
