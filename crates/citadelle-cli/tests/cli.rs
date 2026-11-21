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
fn icons_searches_a_packs_names_one_per_line() {
    let output = Home::new(None).run(&["icons", "lucide", "fork"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    assert!(
        stdout(&output).lines().any(|line| line == "git-fork"),
        "{}",
        stdout(&output)
    );
}

#[test]
fn icons_without_a_pack_lists_the_clients_own_icons() {
    let output = Home::new(None).run(&["icons", "--json"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(json.as_array().unwrap().len(), 40, "{json}");
}

#[test]
fn icons_refuses_an_unknown_pack() {
    let output = Home::new(None).run(&["icons", "material", "home"]);
    assert_eq!(output.status.code(), Some(1), "{}", all_text(&output));
    assert!(all_text(&output).contains("unknown icon pack \"material\"; packs: lucide"));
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

impl Home {
    fn run_with_stdin(&self, args: &[&str], stdin: &str) -> Output {
        use std::io::Write;
        use std::process::Stdio;
        let mut child = Command::new(env!("CARGO_BIN_EXE_citadelle"))
            .args(args)
            .env("APPDATA", self.appdata.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(stdin.as_bytes())
            .unwrap();
        child.wait_with_output().unwrap()
    }

    fn user_text(&self) -> String {
        fs::read_to_string(self.appdata.path().join("Citadelle").join("config.toml"))
            .unwrap_or_default()
    }
}

const DEPLOY: &str = "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make deploy\"\n";

#[test]
fn actions_add_reads_the_block_from_stdin_and_writes_the_user_file() {
    let home = Home::new(None);
    let output = home.run_with_stdin(&["actions", "add"], DEPLOY);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    assert_eq!(home.user_text(), DEPLOY);
    assert!(stdout(&output).contains("deploy"), "{}", all_text(&output));
}

#[test]
fn actions_add_reads_the_block_from_a_file() {
    let home = Home::new(None);
    let file = home.appdata.path().join("deploy.toml");
    fs::write(&file, DEPLOY).unwrap();
    let output = home.run(&["actions", "add", "--from", arg(&file)]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    assert_eq!(home.user_text(), DEPLOY);
}

#[test]
fn a_refused_write_exits_1_and_bad_toml_exits_2() {
    let home = Home::new(Some(DEPLOY));
    let output = home.run_with_stdin(&["actions", "add"], DEPLOY);
    assert_eq!(output.status.code(), Some(1), "{}", all_text(&output));
    let output = home.run_with_stdin(&["actions", "add"], "[[action]\n");
    assert_eq!(output.status.code(), Some(2), "{}", all_text(&output));
    let output = home.run(&["actions", "update", "deploy", "--set", "label"]);
    assert_eq!(output.status.code(), Some(2), "{}", all_text(&output));
    assert_eq!(home.user_text(), DEPLOY);
}

#[test]
fn actions_update_sets_and_unsets_fields() {
    let home = Home::new(Some(
        "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make deploy\"\ntimeout = 5\n",
    ));
    let output = home.run(&[
        "actions",
        "update",
        "deploy",
        "--set",
        "label=\"Ship\"",
        "--set",
        "places=[\"toolbar\"]",
        "--unset",
        "timeout",
    ]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    assert_eq!(
        home.user_text(),
        "[[action]]\nid = \"deploy\"\nlabel = \"Ship\"\ncommand = \"make deploy\"\nplaces = [\"toolbar\"]\n"
    );
}

#[test]
fn actions_update_on_a_built_in_writes_an_override() {
    let home = Home::new(None);
    let output = home.run(&[
        "actions",
        "update",
        "builtin.push",
        "--set",
        "enabled=false",
    ]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    assert_eq!(
        home.user_text(),
        "[[action]]\nid = \"builtin.push\"\nenabled = false\n"
    );
}

#[test]
fn actions_remove_refuses_a_built_in_with_the_hint() {
    let home = Home::new(None);
    let output = home.run(&["actions", "remove", "builtin.push"]);
    assert_eq!(output.status.code(), Some(1), "{}", all_text(&output));
    assert!(
        all_text(&output).contains("enabled = false"),
        "{}",
        all_text(&output)
    );
}

#[test]
fn actions_remove_takes_the_entry_out() {
    let home = Home::new(Some(DEPLOY));
    let output = home.run(&["actions", "remove", "deploy"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    assert_eq!(home.user_text(), "");
}

#[test]
fn actions_list_shows_layers_and_marks_and_get_shows_field_sources() {
    let home = Home::new(Some(GOOD_USER_FILE));
    let output = home.run(&["actions", "list"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    let text = stdout(&output);
    let push = text
        .lines()
        .find(|line| line.starts_with("builtin.push"))
        .unwrap_or_else(|| panic!("{text}"));
    assert!(push.contains("overridden by user"), "{push}");
    assert!(push.contains("disabled"), "{push}");

    let output = home.run(&["actions", "get", "builtin.push"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    let text = stdout(&output);
    let field = |name: &str| {
        text.lines()
            .find(|line| line.split_whitespace().next() == Some(name))
            .unwrap_or_else(|| panic!("no {name} in:\n{text}"))
            .to_owned()
    };
    let enabled = field("enabled");
    assert!(
        enabled.contains("false") && enabled.contains("user"),
        "{enabled}"
    );
    assert!(field("command").contains("built-in"), "{text}");

    let output = home.run(&["actions", "get", "nope"]);
    assert_eq!(output.status.code(), Some(1), "{}", all_text(&output));
}

#[test]
fn actions_list_json_marks_unreviewed_actions() {
    let home = Home::new(Some(DEPLOY));
    let output = home.run(&["actions", "list", "--json"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    let deploy = json["actions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|action| action["id"] == "deploy")
        .unwrap()
        .clone();
    assert_eq!(deploy["layer"], "user");
    assert_eq!(deploy["unreviewed"], false);
}

#[test]
fn actions_export_json_prints_the_entries() {
    let home = Home::new(Some(DEPLOY));
    let output = home.run(&["actions", "export", "--json"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(
        json,
        serde_json::json!([{ "id": "deploy", "label": "Deploy", "command": "make deploy" }])
    );

    let output = Home::new(None).run(&["actions", "export", "--json"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    assert_eq!(
        stdout(&output),
        "[]
"
    );
}

#[test]
fn actions_with_repo_target_the_repo_file() {
    let home = Home::new(None);
    let repo = repo(None);
    let output = home.run_with_stdin(&["actions", "add", "--repo", arg(repo.path())], DEPLOY);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    assert_eq!(
        fs::read_to_string(repo.path().join(".citadelle.toml")).unwrap(),
        DEPLOY
    );
    assert_eq!(home.user_text(), "");

    // Reads without --repo show built-in and user actions only.
    let output = home.run(&["actions", "list"]);
    assert!(!stdout(&output).contains("deploy"), "{}", stdout(&output));
    let output = home.run(&["actions", "list", "--repo", arg(repo.path())]);
    let text = stdout(&output);
    let deploy = text
        .lines()
        .find(|line| line.starts_with("deploy"))
        .unwrap_or_else(|| panic!("{text}"));
    assert!(deploy.contains("untrusted"), "{deploy}");

    let output = home.run(&["actions", "export", "--repo", arg(repo.path())]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    assert_eq!(stdout(&output), DEPLOY);
}

#[test]
fn actions_import_adds_or_updates_and_stops_at_the_first_refusal() {
    let home = Home::new(Some(DEPLOY));
    let file = home.appdata.path().join("import.toml");
    fs::write(
        &file,
        "[[action]]\nid = \"deploy\"\nlabel = \"Ship\"\n\n[[action]]\nid = \"bad\"\nlabel = \"Bad\"\n\n[[action]]\nid = \"never\"\nlabel = \"N\"\ncommand = \"x\"\n",
    )
    .unwrap();
    let output = home.run(&["actions", "import", arg(&file)]);
    assert_eq!(output.status.code(), Some(1), "{}", all_text(&output));
    let user = home.user_text();
    assert!(user.contains("\"Ship\""), "{user}");
    assert!(!user.contains("never"), "{user}");
}

#[test]
fn changes_list_and_undo_from_the_cli() {
    let home = Home::new(None);
    home.run_with_stdin(&["actions", "add"], DEPLOY);
    home.run(&["actions", "update", "deploy", "--set", "label=\"Ship\""]);

    let output = home.run(&["changes", "list", "--json"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    let changes: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    let changes = changes.as_array().unwrap();
    assert_eq!(changes.len(), 2);
    assert_eq!(changes[0]["writer"], "cli");
    let newest = changes[0]["id"].as_str().unwrap().to_owned();
    let oldest = changes[1]["id"].as_str().unwrap().to_owned();

    let output = home.run(&["changes", "list", "--action", "builtin.push"]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    assert!(!stdout(&output).contains(&newest), "{}", stdout(&output));
    let output = home.run(&["changes", "list"]);
    assert!(stdout(&output).contains(&newest), "{}", stdout(&output));

    // The older change is refused: the newer one must be undone first.
    let output = home.run(&["changes", "undo", &oldest]);
    assert_eq!(output.status.code(), Some(1), "{}", all_text(&output));
    assert!(all_text(&output).contains(&newest), "{}", all_text(&output));

    let output = home.run(&["changes", "undo", &newest]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));
    assert_eq!(home.user_text(), DEPLOY);
}

#[test]
fn a_cli_write_to_a_trusted_repo_file_keeps_it_trusted() {
    let home = Home::new(None);
    let repo = repo(Some(DEPLOY));
    let common_dir = citadelle_git::Repo::open(repo.path()).unwrap().common_dir;
    let mut history = citadelle_core::TrustHistory::default();
    history.trust(&citadelle_core::hash_repo_file(DEPLOY.as_bytes()), DEPLOY);
    let state = home.appdata.path().join("Citadelle").join("state.json");
    citadelle_core::save_trust_history(&state, &common_dir, &history).unwrap();

    let output = home.run(&[
        "actions",
        "update",
        "deploy",
        "--repo",
        arg(repo.path()),
        "--set",
        "label=\"Ship\"",
    ]);
    assert_eq!(output.status.code(), Some(0), "{}", all_text(&output));

    let output = home.run(&["actions", "list", "--repo", arg(repo.path())]);
    let text = stdout(&output);
    let deploy = text
        .lines()
        .find(|line| line.starts_with("deploy"))
        .unwrap_or_else(|| panic!("{text}"));
    assert!(deploy.contains("Ship"), "{deploy}");
    assert!(!deploy.contains("untrusted"), "{deploy}");
}
