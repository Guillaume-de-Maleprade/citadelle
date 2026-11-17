//! Action writes through the config store (spec §29.1): add, update and
//! remove on the user file and a repo file, on real files in a temp folder.

use std::fs;
use std::path::{Path, PathBuf};

use citadelle_core::{ConfigStore, FieldChange, Layer, RepoFile, Target, WriteError, Writer};
use tempfile::TempDir;

/// A temp user folder (`%APPDATA%\Citadelle`) and a temp repo root.
struct Fixture {
    folder: TempDir,
    repo: TempDir,
}

impl Fixture {
    fn new() -> Self {
        Self {
            folder: tempfile::tempdir().unwrap(),
            repo: tempfile::tempdir().unwrap(),
        }
    }

    fn store(&self) -> ConfigStore {
        ConfigStore::new(self.folder.path())
    }

    fn user_file(&self) -> PathBuf {
        self.folder.path().join("config.toml")
    }

    fn repo_path(&self) -> PathBuf {
        self.repo.path().join(".citadelle.toml")
    }

    fn repo_target(&self) -> Target {
        Target::Repo(RepoFile {
            path: self.repo_path(),
            trust_key: "common-dir".to_owned(),
        })
    }

    fn write_user(&self, text: &str) {
        fs::write(self.user_file(), text).unwrap();
    }

    fn user_text(&self) -> String {
        read(&self.user_file())
    }
}

fn read(path: &Path) -> String {
    fs::read_to_string(path).unwrap()
}

fn set(field: &str, value: &str) -> FieldChange {
    FieldChange::Set {
        field: field.to_owned(),
        value: value.to_owned(),
    }
}

fn unset(field: &str) -> FieldChange {
    FieldChange::Unset {
        field: field.to_owned(),
    }
}

const DEPLOY: &str = "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make deploy\"\n";

#[test]
fn add_appends_the_action_to_the_user_file_and_returns_it_effective() {
    let fixture = Fixture::new();
    let before = "# mine\n[settings]\ntheme = \"light\"\n\n[[action]]\nid = \"a\" # keep\nlabel = \"A\"\ncommand = \"x\"\n";
    fixture.write_user(before);

    let written = fixture
        .store()
        .add(&Target::User, Writer::Cli, DEPLOY)
        .unwrap();

    assert_eq!(fixture.user_text(), format!("{before}\n{DEPLOY}"));
    let action = written.action.unwrap();
    assert_eq!(action.id, "deploy");
    assert_eq!(action.layer, Layer::User);
    assert_eq!(action.command, "make deploy");
    assert_eq!(written.file, fixture.user_file().display().to_string());
}

#[test]
fn add_creates_the_user_file_when_missing() {
    let fixture = Fixture::new();
    fixture
        .store()
        .add(&Target::User, Writer::Cli, DEPLOY)
        .unwrap();
    assert_eq!(fixture.user_text(), DEPLOY);
}

#[test]
fn add_is_refused_when_the_id_exists_in_the_target_file() {
    let fixture = Fixture::new();
    fixture.write_user(DEPLOY);
    let error = fixture
        .store()
        .add(&Target::User, Writer::Cli, DEPLOY)
        .unwrap_err();
    assert!(matches!(error, WriteError::Refused(_)), "{error}");
    assert!(error.to_string().contains("\"deploy\""), "{error}");
    assert_eq!(fixture.user_text(), DEPLOY);
}

#[test]
fn add_of_a_lower_layer_id_writes_an_override() {
    let fixture = Fixture::new();
    let written = fixture
        .store()
        .add(
            &Target::User,
            Writer::Cli,
            "[[action]]\nid = \"builtin.push\"\nshortcut = \"ctrl+shift+u\"\n",
        )
        .unwrap();
    let action = written.action.unwrap();
    assert_eq!(action.layer, Layer::BuiltIn);
    assert_eq!(action.overridden_by, vec![Layer::User]);
    assert_eq!(action.shortcut.as_deref(), Some("ctrl+shift+u"));
}

#[test]
fn invalid_input_is_refused_and_nothing_is_written() {
    let fixture = Fixture::new();
    fixture.write_user(DEPLOY);
    let store = fixture.store();

    let error = store
        .add(
            &Target::User,
            Writer::Cli,
            "[[action]]\nid = \"b\"\nlabel = \"B\"\ncommand = \"x\"\nplaces = [\"sidebar\"]\n",
        )
        .unwrap_err();
    assert!(matches!(error, WriteError::Refused(_)), "{error}");
    assert!(
        error
            .to_string()
            .contains("action \"b\": places: unknown place \"sidebar\""),
        "{error}"
    );

    let error = store
        .add(&Target::User, Writer::Cli, "[[action]\nid = 1")
        .unwrap_err();
    assert!(matches!(error, WriteError::BadInput(_)), "{error}");

    let error = store
        .add(&Target::User, Writer::Cli, &format!("{DEPLOY}{DEPLOY}"))
        .unwrap_err();
    assert!(matches!(error, WriteError::BadInput(_)), "{error}");

    let error = store
        .update(
            &Target::User,
            Writer::Cli,
            "deploy",
            &[set("places", "[nope")],
        )
        .unwrap_err();
    assert!(matches!(error, WriteError::BadInput(_)), "{error}");

    assert_eq!(fixture.user_text(), DEPLOY);
    assert!(store.changes(None).is_empty());
}

#[test]
fn a_write_to_a_file_that_fails_to_load_is_refused_naming_the_error() {
    let fixture = Fixture::new();
    let broken = "[[action]]\nid = \"a\"\nbogus = 1\n";
    fixture.write_user(broken);
    let error = fixture
        .store()
        .add(&Target::User, Writer::Cli, DEPLOY)
        .unwrap_err();
    assert!(error.to_string().contains("bogus"), "{error}");
    assert_eq!(fixture.user_text(), broken);
}

#[test]
fn update_changes_only_the_given_fields_of_the_entry() {
    let fixture = Fixture::new();
    let before = "[[action]]\nid = \"deploy\" # mine\nlabel = \"Deploy\"\ncommand = \"make deploy\"\ntimeout = 5\n";
    fixture.write_user(before);

    let written = fixture
        .store()
        .update(
            &Target::User,
            Writer::Cli,
            "deploy",
            &[
                set("label", "\"Ship\""),
                set("places", "[\"toolbar\"]"),
                unset("timeout"),
            ],
        )
        .unwrap();

    assert_eq!(
        fixture.user_text(),
        "[[action]]\nid = \"deploy\" # mine\nlabel = \"Ship\"\ncommand = \"make deploy\"\nplaces = [\"toolbar\"]\n"
    );
    let action = written.action.unwrap();
    assert_eq!(action.label, "Ship");
    assert_eq!(action.timeout, None);
}

#[test]
fn update_of_a_built_in_writes_an_override_holding_only_the_changed_fields() {
    let fixture = Fixture::new();
    let written = fixture
        .store()
        .update(
            &Target::User,
            Writer::Cli,
            "builtin.push",
            &[set("shortcut", "\"ctrl+shift+u\"")],
        )
        .unwrap();
    assert_eq!(
        fixture.user_text(),
        "[[action]]\nid = \"builtin.push\"\nshortcut = \"ctrl+shift+u\"\n"
    );
    assert_eq!(written.action.unwrap().overridden_by, vec![Layer::User]);
}

#[test]
fn setting_a_field_back_to_the_lower_value_removes_it_from_the_override() {
    let fixture = Fixture::new();
    fixture.write_user(
        "[[action]]\nid = \"builtin.push\"\nlabel = \"Send\"\nshortcut = \"ctrl+shift+u\"\n",
    );
    let store = fixture.store();

    store
        .update(
            &Target::User,
            Writer::Cli,
            "builtin.push",
            &[set("label", "\"Push\"")],
        )
        .unwrap();
    assert_eq!(
        fixture.user_text(),
        "[[action]]\nid = \"builtin.push\"\nshortcut = \"ctrl+shift+u\"\n"
    );

    // An override left with nothing to change is removed whole.
    let written = store
        .update(
            &Target::User,
            Writer::Cli,
            "builtin.push",
            &[unset("shortcut")],
        )
        .unwrap();
    assert_eq!(fixture.user_text(), "");
    assert!(written.action.unwrap().overridden_by.is_empty());
}

#[test]
fn update_is_refused_for_an_unknown_action_or_a_new_id() {
    let fixture = Fixture::new();
    fixture.write_user(DEPLOY);
    let store = fixture.store();
    let error = store
        .update(&Target::User, Writer::Cli, "nope", &[set("label", "\"X\"")])
        .unwrap_err();
    assert!(matches!(error, WriteError::Refused(_)), "{error}");
    let error = store
        .update(
            &Target::User,
            Writer::Cli,
            "deploy",
            &[set("id", "\"other\"")],
        )
        .unwrap_err();
    assert!(matches!(error, WriteError::Refused(_)), "{error}");
    assert_eq!(fixture.user_text(), DEPLOY);
}

#[test]
fn remove_takes_the_entry_out_of_the_target_file() {
    let fixture = Fixture::new();
    let other = "[[action]]\nid = \"a\"\nlabel = \"A\"\ncommand = \"x\"\n";
    fixture.write_user(&format!("{other}\n{DEPLOY}"));
    let written = fixture
        .store()
        .remove(&Target::User, Writer::Cli, "deploy")
        .unwrap();
    assert_eq!(fixture.user_text(), other);
    assert!(written.action.is_none());
}

#[test]
fn removing_an_override_falls_back_to_the_layer_underneath() {
    let fixture = Fixture::new();
    fixture.write_user("[[action]]\nid = \"builtin.push\"\nlabel = \"Send\"\n");
    let written = fixture
        .store()
        .remove(&Target::User, Writer::Cli, "builtin.push")
        .unwrap();
    let action = written.action.unwrap();
    assert_eq!(action.label, "Push");
    assert!(action.overridden_by.is_empty());
}

#[test]
fn removing_a_built_in_is_refused_with_a_hint_to_disable_it() {
    let fixture = Fixture::new();
    let error = fixture
        .store()
        .remove(&Target::User, Writer::Cli, "builtin.push")
        .unwrap_err();
    assert!(matches!(error, WriteError::Refused(_)), "{error}");
    assert!(error.to_string().contains("enabled = false"), "{error}");
    assert!(!fixture.user_file().exists());
}

#[test]
fn removing_an_action_not_in_the_target_file_is_refused() {
    let fixture = Fixture::new();
    fixture.write_user(DEPLOY);
    let error = fixture
        .store()
        .remove(&fixture.repo_target(), Writer::Cli, "deploy")
        .unwrap_err();
    assert!(matches!(error, WriteError::Refused(_)), "{error}");
}

#[test]
fn repo_file_writes_see_user_actions_as_the_lower_layer() {
    let fixture = Fixture::new();
    fixture.write_user(DEPLOY);
    let written = fixture
        .store()
        .update(
            &fixture.repo_target(),
            Writer::Cli,
            "deploy",
            &[set("command", "\"make ship\"")],
        )
        .unwrap();
    assert_eq!(
        read(&fixture.repo_path()),
        "[[action]]\nid = \"deploy\"\ncommand = \"make ship\"\n"
    );
    assert_eq!(
        written.file,
        fixture.repo_path().display().to_string().replace('\\', "/")
    );
    // The repo file is not trusted, so its override has no effect yet.
    let action = written.action.unwrap();
    assert_eq!(action.command, "make deploy");
}

#[test]
fn repo_file_rejects_settings_like_a_load() {
    let fixture = Fixture::new();
    let error = fixture
        .store()
        .add(
            &fixture.repo_target(),
            Writer::Cli,
            "[settings]\ntheme = \"dark\"\n",
        )
        .unwrap_err();
    assert!(matches!(error, WriteError::BadInput(_)), "{error}");
    assert!(!fixture.repo_path().exists());
}

#[test]
fn export_prints_the_target_file_action_entries() {
    let fixture = Fixture::new();
    fixture.write_user(&format!("[settings]\ntheme = \"light\"\n\n{DEPLOY}"));
    let exported = fixture.store().export(&Target::User).unwrap();
    assert_eq!(exported, DEPLOY);
    assert_eq!(fixture.store().export(&fixture.repo_target()).unwrap(), "");
}

#[test]
fn import_adds_or_updates_every_entry_and_stops_at_the_first_refusal() {
    let fixture = Fixture::new();
    fixture.write_user(DEPLOY);
    let store = fixture.store();
    let text = "[[action]]\nid = \"deploy\"\nlabel = \"Ship\"\n\n[[action]]\nid = \"lint\"\nlabel = \"Lint\"\ncommand = \"make lint\"\n\n[[action]]\nid = \"bad\"\nlabel = \"Bad\"\n\n[[action]]\nid = \"never\"\nlabel = \"N\"\ncommand = \"x\"\n";

    let (written, error) = store.import(&Target::User, Writer::Cli, text);

    assert_eq!(written.len(), 2);
    assert!(error.unwrap().to_string().contains("\"bad\""));
    let user = fixture.user_text();
    assert!(user.contains("label = \"Ship\""), "{user}");
    assert!(user.contains("id = \"lint\""), "{user}");
    assert!(!user.contains("never"), "{user}");
    assert_eq!(store.changes(None).len(), 2);
}
