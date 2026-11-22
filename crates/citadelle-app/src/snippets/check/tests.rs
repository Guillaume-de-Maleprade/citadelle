use super::super::*;
use super::*;
use std::fs;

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

    fn write(&self, name: &str, css: &str) {
        fs::write(self.dir.path().join("snippets").join(name), css).unwrap();
    }

    /// Snippets with `enabled` switched on.
    fn snippets(&self, enabled: &[&str]) -> Snippets {
        let snippets = Snippets::new(
            self.dir.path().join("snippets"),
            self.dir.path().join("state.json"),
            false,
        );
        snippets.load();
        let app = tauri::test::mock_app();
        for name in enabled {
            snippets.set_enabled(app.handle(), name, true).unwrap();
        }
        snippets
    }
}

/// `file: kind line:column` per diagnostic, file by file.
fn summary(checks: &[SnippetCheck]) -> Vec<(String, Vec<String>)> {
    checks
        .iter()
        .map(|check| {
            let diagnostics = check
                .diagnostics
                .iter()
                .map(|diagnostic| {
                    let kind = match diagnostic.kind {
                        DiagnosticKind::Read => "read",
                        DiagnosticKind::Syntax => "syntax",
                        DiagnosticKind::Ignored => "ignored",
                    };
                    match (diagnostic.line, diagnostic.column) {
                        (Some(line), Some(column)) => format!("{kind} {line}:{column}"),
                        _ => kind.to_owned(),
                    }
                })
                .collect();
            (check.name.clone(), diagnostics)
        })
        .collect()
}

#[test]
fn check_reports_each_enabled_file_with_its_problems_and_changes_nothing() {
    let setup = Setup::new();
    setup.write("clean.css", "body { color: red; }\n:root { --bg: #000; }\n");
    setup.write(
        "mistakes.css",
        "a { color: red; }\nb { color blue; }\n.c { margin: ; }\nd { color: green; }\n",
    );
    setup.write(
        "resources.css",
        "@import 'other.css';\nbody {\n  color: red;\n  background: url(cat.png);\n}\n",
    );
    setup.write("disabled.css", "a { color blue; }");
    let snippets = setup.snippets(&["clean.css", "mistakes.css", "resources.css"]);
    let before = serde_json::to_value(snippets.view()).unwrap();

    let checks = snippets.check();

    assert_eq!(
        summary(&checks),
        [
            ("clean.css".to_owned(), vec![]),
            (
                "mistakes.css".to_owned(),
                vec!["syntax 2:5".to_owned(), "syntax 3:6".to_owned()]
            ),
            (
                "resources.css".to_owned(),
                vec!["ignored 1:1".to_owned(), "ignored 4:3".to_owned()]
            ),
        ]
    );
    let ignored = &checks[2].diagnostics;
    assert!(ignored[0].message.contains("@import"), "{ignored:?}");
    assert!(ignored[1].message.contains("url()"), "{ignored:?}");
    assert!(checks[1].file.ends_with("mistakes.css"));
    // Informative only: the usable CSS of every file still applies, choices unchanged.
    assert_eq!(serde_json::to_value(snippets.view()).unwrap(), before);
    let applied = snippets.view().applied;
    assert!(applied[1].css.contains("d { color: green; }"));
    assert!(applied[2].css.contains("color: red"));
}

#[test]
fn check_reports_a_missing_or_unreadable_enabled_file_as_a_read_problem() {
    let setup = Setup::new();
    setup.write("gone.css", "a { color: red; }");
    setup.write("kept.css", "a { color: blue; }");
    setup.write("odd.css", "a { color: green; }");
    let snippets = setup.snippets(&["gone.css", "kept.css", "odd.css"]);
    let folder = setup.dir.path().join("snippets");
    fs::remove_file(folder.join("gone.css")).unwrap();
    // A folder where the file was can't be read as one.
    fs::remove_file(folder.join("odd.css")).unwrap();
    fs::create_dir(folder.join("odd.css")).unwrap();

    let checks = snippets.check();

    assert_eq!(
        summary(&checks),
        [
            ("gone.css".to_owned(), vec!["read".to_owned()]),
            ("kept.css".to_owned(), vec![]),
            ("odd.css".to_owned(), vec!["read".to_owned()]),
        ]
    );
    assert!(checks[0].diagnostics[0].message.contains("gone.css"));
    assert!(checks[2].diagnostics[0].message.contains("odd.css"));
}

#[test]
fn checking_again_reads_the_saved_contents_afresh() {
    let setup = Setup::new();
    setup.write("a.css", "a { color blue; }");
    let snippets = setup.snippets(&["a.css"]);
    assert_eq!(summary(&snippets.check())[0].1, ["syntax 1:5"]);

    setup.write("a.css", "a { color: blue; }");

    assert_eq!(summary(&snippets.check())[0].1, Vec::<String>::new());
}

#[test]
fn check_reports_an_unclosed_block_and_stray_brackets() {
    let setup = Setup::new();
    setup.write("open.css", "a { color: red; }\nb { color: blue;\n");
    setup.write("stray.css", "a { color: red; } }\nb { color: blue; }\n");
    let snippets = setup.snippets(&["open.css", "stray.css"]);

    let checks = snippets.check();

    assert_eq!(
        summary(&checks),
        [
            ("open.css".to_owned(), vec!["syntax 2:1".to_owned()]),
            ("stray.css".to_owned(), vec!["syntax 1:19".to_owned()]),
        ]
    );
}

#[test]
fn check_reports_an_import_hidden_behind_cdo_as_ignored() {
    let setup = Setup::new();
    setup.write(
        "cdo.css",
        "<!-- @import \"https://example.com/x.css\";\na { color: red; }\n",
    );
    let snippets = setup.snippets(&["cdo.css"]);

    let checks = snippets.check();

    assert_eq!(summary(&checks)[0].1, ["ignored 1:6"]);
    assert!(checks[0].diagnostics[0].message.contains("@import"));
}
