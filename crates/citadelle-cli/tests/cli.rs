//! `citadelle.exe` run as a user runs it (spec §28.1, §30): output and exit
//! codes, with `%APPDATA%` pointed at a temp folder.

use std::fs;
use std::path::Path;
use std::process::{Command, Output};

use tempfile::TempDir;

/// A temp `%APPDATA%`, holding `Citadelle\config.toml` when given.
struct Home {
    appdata: TempDir,
}

impl Home {
    fn new(user_file: Option<&str>) -> Self {
        let appdata = tempfile::tempdir().unwrap();
        if let Some(text) = user_file {
            let folder = appdata.path().join("Citadelle");
            fs::create_dir_all(&folder).unwrap();
            fs::write(folder.join("config.toml"), text).unwrap();
        }
        Self { appdata }
    }

    fn run(&self, args: &[&str]) -> Output {
        Command::new(env!("CARGO_BIN_EXE_citadelle"))
            .args(args)
            .env("APPDATA", self.appdata.path())
            .output()
            .unwrap()
    }
}

fn stdout(output: &Output) -> String {
    String::from_utf8_lossy(&output.stdout).into_owned()
}

fn all_text(output: &Output) -> String {
    format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    )
}

/// A fresh git repo holding `.citadelle.toml` when given.
fn repo(repo_file: Option<&str>) -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    let status = Command::new("git")
        .args(["init", "-q", "-b", "main"])
        .current_dir(dir.path())
        .status()
        .unwrap();
    assert!(status.success());
    if let Some(text) = repo_file {
        fs::write(dir.path().join(".citadelle.toml"), text).unwrap();
    }
    dir
}

fn arg(path: &Path) -> &str {
    path.to_str().unwrap()
}

const GOOD_USER_FILE: &str = r#"
[[action]]
id = "open-in-code"
label = "Open in VS Code"
command = "code ${repo}"
places = ["toolbar"]

[[action]]
id = "builtin.push"
enabled = false
"#;

#[test]
fn check_without_a_user_file_is_valid_and_lists_the_built_ins() {
    let home = Home::new(None);
    let output = home.run(&["check"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    let text = stdout(&output);
    assert!(text.contains("builtin.push"), "{text}");
}

#[test]
fn check_lists_user_actions_with_their_layer_and_marks() {
    let home = Home::new(Some(GOOD_USER_FILE));
    let output = home.run(&["check"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    let text = stdout(&output);
    let line = |id: &str| {
        text.lines()
            .find(|line| line.split_whitespace().next() == Some(id))
            .unwrap_or_else(|| panic!("no line for {id} in:\n{text}"))
            .to_owned()
    };
    assert!(line("open-in-code").contains("user"), "{text}");
    let push = line("builtin.push");
    assert!(push.contains("overridden"), "{push}");
    assert!(push.contains("disabled"), "{push}");
}

#[test]
fn check_exits_1_on_a_config_error_and_prints_the_shared_error_text() {
    let home = Home::new(Some(
        "[[action]]\nid = \"a\"\nlabel = \"A\"\ncommand = \"true\"\nplaces = [\"sidebar\"]\n",
    ));
    let output = home.run(&["check"]);
    assert_eq!(output.status.code(), Some(1), "{}", all_text(&output));
    assert!(
        all_text(&output).contains("action \"a\": places: unknown place \"sidebar\""),
        "{}",
        all_text(&output)
    );
}

#[test]
fn check_exits_2_on_a_parse_error() {
    let home = Home::new(Some("[[action]\nid = \"a\"\n"));
    let output = home.run(&["check"]);
    assert_eq!(output.status.code(), Some(2), "{}", all_text(&output));
    assert!(
        all_text(&output).contains("config.toml:1:"),
        "{}",
        all_text(&output)
    );
}

#[test]
fn a_parse_error_in_one_file_wins_over_a_config_error_in_the_other() {
    let home = Home::new(Some("[[action]]\nid = \"a\"\nbogus = 1\n"));
    let repo = repo(Some("not toml ="));
    let output = home.run(&["check", arg(repo.path())]);
    assert_eq!(output.status.code(), Some(2), "{}", all_text(&output));
}

#[test]
fn check_with_a_repo_validates_its_repo_file_and_lists_its_actions() {
    let home = Home::new(None);
    let repo = repo(Some(
        "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make deploy\"\n",
    ));
    let output = home.run(&["check", arg(repo.path())]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    let text = stdout(&output);
    let deploy = text
        .lines()
        .find(|line| line.starts_with("deploy"))
        .unwrap_or_else(|| panic!("{text}"));
    // The CLI can't trust a repo file (spec §30); a never-reviewed one is untrusted.
    assert!(deploy.contains("repo"), "{deploy}");
    assert!(deploy.contains("untrusted"), "{deploy}");
}

#[test]
fn check_exits_1_on_a_config_error_in_the_repo_file() {
    let home = Home::new(None);
    let repo = repo(Some("[settings]\ntheme = \"dark\"\n"));
    let output = home.run(&["check", arg(repo.path())]);
    assert_eq!(output.status.code(), Some(1), "{}", all_text(&output));
    assert!(
        all_text(&output).contains(".citadelle.toml"),
        "{}",
        all_text(&output)
    );
}

#[test]
fn check_on_a_folder_that_is_not_a_repo_is_a_bad_argument() {
    let home = Home::new(None);
    let folder = tempfile::tempdir().unwrap();
    let output = home.run(&["check", arg(folder.path())]);
    assert_eq!(output.status.code(), Some(2), "{}", all_text(&output));
}

#[test]
fn check_json_prints_files_errors_and_actions() {
    let home = Home::new(Some("[[action]]\nid = \"a\"\nbogus = 1\n"));
    let output = home.run(&["check", "--json"]);
    assert_eq!(output.status.code(), Some(1), "{}", all_text(&output));
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(json["valid"], false);
    assert_eq!(json["files"][0]["kind"], "config");
    assert!(
        json["files"][0]["error"]
            .as_str()
            .unwrap()
            .contains("bogus")
    );
    assert!(
        json["actions"]
            .as_array()
            .unwrap()
            .iter()
            .any(|action| action["id"] == "builtin.push")
    );
}

#[test]
fn schema_prints_places_variables_input_types_and_fields() {
    let output = Home::new(None).run(&["schema"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    let text = stdout(&output);
    for expected in ["commit-box", "${shas}", "checkbox", "timeout", "terminal"] {
        assert!(text.contains(expected), "no {expected} in:\n{text}");
    }
}

#[test]
fn schema_json_is_the_core_schema() {
    let output = Home::new(None).run(&["schema", "--json"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(
        json,
        serde_json::to_value(citadelle_core::schema()).unwrap()
    );
}

#[test]
fn an_unknown_command_or_flag_exits_2() {
    let output = Home::new(None).run(&["check", "--nope"]);
    assert_eq!(output.status.code(), Some(2), "{}", all_text(&output));
}

#[test]
fn opening_a_folder_that_does_not_exist_exits_2_without_starting_the_app() {
    let home = Home::new(None);
    let missing = home.appdata.path().join("no-such-folder");
    let output = home.run(&[arg(&missing)]);
    assert_eq!(output.status.code(), Some(2), "{}", all_text(&output));
    assert!(
        all_text(&output).contains("no-such-folder"),
        "{}",
        all_text(&output)
    );
}
