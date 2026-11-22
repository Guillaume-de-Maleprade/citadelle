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

/// What browsers skip at the top of a stylesheet, or take as a malformed
/// rule, never hides an import from the policy.
#[test]
fn an_import_behind_cdo_cdc_or_a_stray_token_is_still_ignored() {
    let css = concat!(
        "<!-- @import \"https://example.com/a.css\";\n",
        "--> <!-- /* c */ @import url(https://example.com/b.css);\n",
        "} @import 'c.css';\n",
        "<!-- body { color: red; } -->\n",
    );

    let filtered = policy::filter_resources(css);

    assert!(!filtered.css.contains("import"), "{}", filtered.css);
    assert!(!filtered.css.contains("example.com"), "{}", filtered.css);
    assert!(
        filtered.css.contains("body { color: red; }"),
        "{}",
        filtered.css
    );
    let ignored: Vec<(u32, u32, &str)> = filtered
        .ignored
        .iter()
        .map(|ignored| (ignored.line, ignored.column, ignored.construct.as_str()))
        .collect();
    assert_eq!(
        ignored,
        [(1, 6, "@import"), (2, 18, "@import"), (3, 1, "@import")]
    );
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

/// A started `Snippets` whose change events arrive on `changed`.
struct Live {
    app: tauri::App<tauri::test::MockRuntime>,
    snippets: Snippets,
    changed: std::sync::mpsc::Receiver<()>,
}

impl Live {
    fn start(setup: &Setup, bypassed: bool) -> Self {
        let app = tauri::test::mock_app();
        let (sent, changed) = std::sync::mpsc::channel();
        app.listen_any(CHANGED_EVENT, move |_| {
            let _ = sent.send(());
        });
        let snippets = setup.snippets(bypassed);
        snippets.start(app.handle());
        Self {
            app,
            snippets,
            changed,
        }
    }

    fn enable(&self, name: &str) {
        self.snippets
            .set_enabled(self.app.handle(), name, true)
            .unwrap();
    }

    /// Waits until `done` holds for the current view, through change events,
    /// for at most 5 seconds.
    fn wait_for(&self, what: &str, done: impl Fn(&SnippetsView) -> bool) {
        let end = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !done(&self.snippets.view()) {
            let left = end.saturating_duration_since(std::time::Instant::now());
            if self.changed.recv_timeout(left).is_err() {
                panic!("timed out waiting for {what}: {:?}", self.snippets.view());
            }
        }
    }
}

fn css_of<'a>(view: &'a SnippetsView, name: &str) -> Option<&'a str> {
    view.applied
        .iter()
        .find(|snippet| snippet.name == name)
        .map(|snippet| snippet.css.as_str())
}

#[test]
fn saved_edits_apply_live_including_replace_saves_and_resource_prevention() {
    let setup = Setup::new();
    setup.write("a.css", "body { color: red; }");
    setup.write("b.css", "body { margin: 1px; }");
    let live = Live::start(&setup, false);
    live.enable("a.css");
    live.enable("b.css");

    setup.write("a.css", "body { color: green; }");
    live.wait_for("the edit", |view| {
        css_of(view, "a.css") == Some("body { color: green; }")
    });

    // An editor's replace save: write a temporary file, then move it over.
    fs::write(setup.folder().join("a.css.tmp"), "body { color: blue; }").unwrap();
    fs::rename(
        setup.folder().join("a.css.tmp"),
        setup.folder().join("a.css"),
    )
    .unwrap();
    live.wait_for("the replace save", |view| {
        css_of(view, "a.css") == Some("body { color: blue; }")
    });

    setup.write(
        "a.css",
        "body { color: teal; background: url(https://example.com/x.png); }\n.broken { color: ; }",
    );
    live.wait_for("the filtered edit", |view| {
        css_of(view, "a.css").is_some_and(|css| css.contains("teal"))
    });
    let view = live.snippets.view();
    let css = css_of(&view, "a.css").unwrap();
    assert!(
        !css.contains("url") && !css.contains("example.com"),
        "{css}"
    );
    assert_eq!(applied(&view), ["a.css", "b.css"]);
    assert_eq!(css_of(&view, "b.css"), Some("body { margin: 1px; }"));
    assert!(view.errors.is_empty());
}

#[test]
fn new_files_appear_disabled_and_deleting_a_file_removes_its_styling_and_entry() {
    let setup = Setup::new();
    setup.write("a.css", "body { color: red; }");
    let live = Live::start(&setup, false);
    live.enable("a.css");

    setup.write("new.css", "body { color: blue; }");
    live.wait_for("the new file", |view| {
        listed(view) == [("a.css", true), ("new.css", false)]
    });
    assert_eq!(applied(&live.snippets.view()), ["a.css"]);

    // Editing a disabled file never applies it.
    setup.write("new.css", "body { color: green; }");
    setup.write("a.css", "body { color: teal; }");
    live.wait_for("the later edit", |view| {
        css_of(view, "a.css") == Some("body { color: teal; }")
    });
    assert_eq!(applied(&live.snippets.view()), ["a.css"]);

    fs::remove_file(setup.folder().join("a.css")).unwrap();
    live.wait_for("the deletion", |view| listed(view) == [("new.css", false)]);
    assert!(live.snippets.view().applied.is_empty());
}

#[test]
fn renaming_makes_a_new_disabled_snippet_and_the_old_name_regains_its_choice_on_return() {
    let setup = Setup::new();
    setup.write("old.css", "body { color: red; }");
    let live = Live::start(&setup, false);
    live.enable("old.css");

    fs::rename(
        setup.folder().join("old.css"),
        setup.folder().join("new.css"),
    )
    .unwrap();
    live.wait_for("the rename", |view| listed(view) == [("new.css", false)]);
    assert!(live.snippets.view().applied.is_empty());

    fs::rename(
        setup.folder().join("new.css"),
        setup.folder().join("old.css"),
    )
    .unwrap();
    live.wait_for("the return", |view| listed(view) == [("old.css", true)]);
    assert_eq!(
        css_of(&live.snippets.view(), "old.css"),
        Some("body { color: red; }")
    );
}

#[cfg(windows)]
#[test]
fn an_unreadable_edit_keeps_the_last_version_until_the_file_is_corrected() {
    use std::os::windows::fs::OpenOptionsExt;
    let setup = Setup::new();
    setup.write("a.css", "body { color: red; }");
    setup.write("b.css", "body { margin: 1px; }");
    setup.write("c.css", "body { padding: 1px; }");
    let live = Live::start(&setup, false);
    live.enable("a.css");
    live.enable("b.css");
    let lock = |name: &str| {
        fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(setup.folder().join(name))
            .unwrap()
    };

    let held = lock("a.css");
    // A newly unreadable snippet with no previous version adds nothing.
    let held_c = lock("c.css");
    live.enable("c.css");
    setup.write("b.css", "body { margin: 2px; }");
    live.wait_for("the read error", |view| {
        css_of(view, "b.css") == Some("body { margin: 2px; }")
            && view
                .errors
                .iter()
                .any(|error| error.file.ends_with("a.css"))
    });
    let view = live.snippets.view();
    assert_eq!(applied(&view), ["a.css", "b.css"]);
    assert_eq!(css_of(&view, "a.css"), Some("body { color: red; }"));
    assert_eq!(view.errors.len(), 2);
    assert!(view.errors[0].message.contains("a.css"));
    assert!(view.errors[1].file.ends_with("c.css"));

    drop(held);
    drop(held_c);
    setup.write("a.css", "body { color: green; }");
    live.wait_for("the recovery", |view| {
        css_of(view, "a.css") == Some("body { color: green; }") && view.errors.is_empty()
    });
    assert_eq!(applied(&live.snippets.view()), ["a.css", "b.css", "c.css"]);

    // A deleted file never keeps its stale CSS.
    let held = lock("a.css");
    setup.write("b.css", "body { margin: 3px; }");
    live.wait_for("the second read error", |view| !view.errors.is_empty());
    drop(held);
    fs::remove_file(setup.folder().join("a.css")).unwrap();
    live.wait_for("the deletion", |view| {
        css_of(view, "a.css").is_none() && view.errors.is_empty()
    });
    assert_eq!(applied(&live.snippets.view()), ["b.css", "c.css"]);
}

#[test]
fn a_bypassed_session_lists_file_changes_but_never_applies_them() {
    let setup = Setup::new();
    setup.write("a.css", "body { color: red; }");
    let app = tauri::test::mock_app();
    let snippets = setup.snippets(false);
    snippets.load();
    snippets.set_enabled(app.handle(), "a.css", true).unwrap();
    let live = Live::start(&setup, true);

    setup.write("a.css", "body { color: green; }");
    setup.write("b.css", "body { color: blue; }");
    live.wait_for("the new file", |view| {
        listed(view) == [("a.css", true), ("b.css", false)]
    });
    assert!(live.snippets.view().applied.is_empty());
}

#[test]
fn starting_creates_a_missing_snippets_folder_and_watches_it() {
    let setup = Setup::new();
    fs::remove_dir(setup.folder()).unwrap();
    let live = Live::start(&setup, false);

    setup.write("a.css", "body { color: red; }");
    live.wait_for("the first file", |view| listed(view) == [("a.css", false)]);
}

fn names(names: &[&str]) -> Vec<String> {
    names.iter().map(|name| (*name).to_owned()).collect()
}

fn order(view: &SnippetsView) -> Vec<&str> {
    view.snippets
        .iter()
        .map(|snippet| snippet.name.as_str())
        .collect()
}

#[test]
fn dragging_sets_a_manual_order_that_survives_restart_until_reset() {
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
    assert!(!snippets.load().manual_order);
    snippets.set_enabled(app.handle(), "a.css", true).unwrap();
    snippets.set_enabled(app.handle(), "c.css", true).unwrap();
    while changed.try_recv().is_ok() {}

    snippets
        .set_order(app.handle(), names(&["c.css", "b.css", "a.css"]))
        .unwrap();

    let sent = changed
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    assert!(sent.contains("\"manualOrder\":true"));
    let view = snippets.view();
    assert!(view.manual_order);
    assert_eq!(
        listed(&view),
        [("c.css", true), ("b.css", false), ("a.css", true)]
    );
    assert_eq!(applied(&view), ["c.css", "a.css"]);

    // A restart keeps the order.
    let view = setup.snippets(false).load();
    assert!(view.manual_order);
    assert_eq!(
        listed(&view),
        [("c.css", true), ("b.css", false), ("a.css", true)]
    );

    // An order that isn't the discovered list is refused.
    for wrong in [
        names(&["c.css", "a.css"]),
        names(&["c.css", "b.css", "x.css"]),
        names(&["c.css", "b.css", "a.css", "a.css"]),
    ] {
        assert!(snippets.set_order(app.handle(), wrong).is_err());
    }
    assert_eq!(order(&snippets.view()), ["c.css", "b.css", "a.css"]);

    snippets.reset_order(app.handle()).unwrap();
    let view = snippets.view();
    assert!(!view.manual_order);
    assert_eq!(
        listed(&view),
        [("a.css", true), ("b.css", false), ("c.css", true)]
    );
    assert_eq!(applied(&view), ["a.css", "c.css"]);
    let view = setup.snippets(false).load();
    assert!(!view.manual_order);
    assert_eq!(order(&view), ["a.css", "b.css", "c.css"]);
}

#[test]
fn new_files_append_disabled_in_manual_order_and_take_alphabetical_places_otherwise() {
    let setup = Setup::new();
    setup.write("b.css", "a {}");
    setup.write("d.css", "a {}");
    let app = tauri::test::mock_app();
    let snippets = setup.snippets(false);
    snippets.load();

    // Alphabetical: a new file takes its place at a rescan.
    setup.write("c.css", "a {}");
    assert_eq!(order(&snippets.load()), ["b.css", "c.css", "d.css"]);

    snippets
        .set_order(app.handle(), names(&["d.css", "b.css", "c.css"]))
        .unwrap();

    // Manual: a new file appends disabled at a rescan of the running window,
    // existing entries staying put...
    setup.write("a.css", "a {}");
    let view = snippets.load();
    assert_eq!(
        listed(&view),
        [
            ("d.css", false),
            ("b.css", false),
            ("c.css", false),
            ("a.css", false)
        ]
    );
    // ...and at a startup rescan, a later file appending after it.
    setup.write("0.css", "a {}");
    let view = setup.snippets(false).load();
    assert_eq!(order(&view), ["d.css", "b.css", "c.css", "a.css", "0.css"]);
    assert!(view.snippets.iter().all(|snippet| !snippet.enabled));

    // A missing file keeps its place for when it comes back.
    fs::remove_file(setup.folder().join("b.css")).unwrap();
    assert_eq!(
        order(&snippets.load()),
        ["d.css", "c.css", "a.css", "0.css"]
    );
    setup.write("b.css", "a {}");
    assert_eq!(
        order(&snippets.load()),
        ["d.css", "b.css", "c.css", "a.css", "0.css"]
    );

    // After a reset, later discoveries take alphabetical places again.
    snippets.reset_order(app.handle()).unwrap();
    setup.write("bb.css", "a {}");
    assert_eq!(
        order(&setup.snippets(false).load()),
        ["0.css", "a.css", "b.css", "bb.css", "c.css", "d.css"]
    );
}

#[test]
fn ordering_keeps_unrelated_app_state_and_a_bypassed_launch_changes_nothing() {
    let setup = Setup::new();
    fs::write(setup.state(), r#"{"recentRepos":["C:/repo"]}"#).unwrap();
    setup.write("a.css", "a {}");
    setup.write("b.css", "a {}");
    let app = tauri::test::mock_app();
    let snippets = setup.snippets(false);
    snippets.load();
    snippets.set_enabled(app.handle(), "a.css", true).unwrap();
    snippets
        .set_order(app.handle(), names(&["b.css", "a.css"]))
        .unwrap();
    let state = fs::read_to_string(setup.state()).unwrap();
    assert!(state.contains("C:/repo"));

    // A bypassed launch shows the remembered order, and a new file there
    // leaves the saved preferences alone.
    setup.write("c.css", "a {}");
    let view = setup.snippets(true).load();
    assert!(view.bypassed);
    assert_eq!(
        listed(&view),
        [("b.css", false), ("a.css", true), ("c.css", false)]
    );
    assert_eq!(fs::read_to_string(setup.state()).unwrap(), state);

    snippets.reset_order(app.handle()).unwrap();
    let state = fs::read_to_string(setup.state()).unwrap();
    assert!(state.contains("C:/repo"));
    assert!(state.contains("a.css"));
    assert_eq!(applied(&setup.snippets(false).load()), ["a.css"]);
}

#[test]
fn a_file_appearing_while_running_appends_in_manual_order_and_sorts_in_alphabetical() {
    let setup = Setup::new();
    setup.write("b.css", "a {}");
    setup.write("d.css", "a {}");
    let live = Live::start(&setup, false);
    live.snippets
        .set_order(live.app.handle(), names(&["d.css", "b.css"]))
        .unwrap();

    setup.write("a.css", "a {}");
    live.wait_for("the new file", |view| {
        order(view) == ["d.css", "b.css", "a.css"]
    });
    assert!(!live.snippets.view().snippets[2].enabled);

    live.snippets.reset_order(live.app.handle()).unwrap();
    setup.write("c.css", "a {}");
    live.wait_for("the next file", |view| {
        order(view) == ["a.css", "b.css", "c.css", "d.css"]
    });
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
    let dragged = vec!["c.css".to_owned(), "b.css".to_owned(), "a.css".to_owned()];
    snippets.set_order(app.handle(), dragged).unwrap();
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
        [("c.css", true), ("b.css", false), ("a.css", true)]
    );

    // A restart stays suspended with the choices and the order intact.
    let view = setup.snippets(false).load();
    assert!(view.suspended);
    assert!(view.applied.is_empty());
    assert!(view.manual_order);
    assert_eq!(
        listed(&view),
        [("c.css", true), ("b.css", false), ("a.css", true)]
    );

    // Resuming applies what is there now, in the remembered order.
    setup.write("a.css", "body { color: orange; }");
    let restarted = setup.snippets(false);
    restarted.load();
    restarted.set_suspended(app.handle(), false).unwrap();
    let view = restarted.view();
    assert!(!view.suspended);
    assert_eq!(applied(&view), ["c.css", "a.css"]);
    assert_eq!(view.applied[1].css, "body { color: orange; }");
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
fn launching_bypassed_writes_nothing_but_an_explicit_suspend_saves() {
    let setup = Setup::new();
    setup.write("a.css", "body { color: red; }");
    let app = tauri::test::mock_app();
    let snippets = setup.snippets(false);
    snippets.load();
    snippets.set_enabled(app.handle(), "a.css", true).unwrap();
    snippets
        .set_order(app.handle(), vec!["a.css".to_owned()])
        .unwrap();
    let saved = fs::read_to_string(setup.state()).unwrap();
    // A newcomer in manual order would be remembered by an ordinary launch.
    setup.write("b.css", "body { color: blue; }");

    let live = Live::start(&setup, true);

    assert_eq!(fs::read_to_string(setup.state()).unwrap(), saved);
    // The way out of a recovery launch: suspend, then relaunch normally.
    live.snippets
        .set_suspended(live.app.handle(), true)
        .unwrap();
    let view = setup.snippets(false).load();
    assert!(view.suspended);
    assert!(view.applied.is_empty());
}

#[test]
fn while_suspended_live_file_updates_apply_nothing() {
    let setup = Setup::new();
    setup.write("a.css", "body { color: red; }");
    let live = Live::start(&setup, false);
    live.enable("a.css");
    live.snippets
        .set_suspended(live.app.handle(), true)
        .unwrap();

    setup.write("a.css", "body { color: blue; }");
    setup.write("b.css", "body { color: green; }");
    live.wait_for("the new file", |view| view.snippets.len() == 2);

    let view = live.snippets.view();
    assert!(view.applied.is_empty());
    assert!(view.errors.is_empty());

    live.snippets
        .set_suspended(live.app.handle(), false)
        .unwrap();
    assert_eq!(
        css_of(&live.snippets.view(), "a.css"),
        Some("body { color: blue; }")
    );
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
