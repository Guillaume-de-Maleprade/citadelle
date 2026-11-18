//! The config change history and per-action undo (spec §29.2), and the trust
//! record kept for the app's own repo file writes (spec §32.1).

use std::fs;
use std::path::PathBuf;

use citadelle_core::{
    ConfigStore, FieldChange, RepoFile, Target, Trust, TrustHistory, WriteError, Writer,
    hash_repo_file, load_trust_history, save_trust_history,
};
use tempfile::TempDir;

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

    fn state_file(&self) -> PathBuf {
        self.folder.path().join("state.json")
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

    fn user_text(&self) -> String {
        fs::read_to_string(self.user_file()).unwrap_or_default()
    }
}

fn set(field: &str, value: &str) -> FieldChange {
    FieldChange::Set {
        field: field.to_owned(),
        value: value.to_owned(),
    }
}

const DEPLOY: &str = "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make deploy\"\n";

#[test]
fn every_write_records_a_change_with_its_before_and_after_entry() {
    let fixture = Fixture::new();
    let store = fixture.store();
    let added = store.add(&Target::User, Writer::Cli, DEPLOY).unwrap();
    let updated = store
        .update(
            &Target::User,
            Writer::Mcp,
            "deploy",
            &[set("label", "\"Ship\"")],
        )
        .unwrap();

    let changes = store.changes(None);
    assert_eq!(changes.len(), 2);
    // Newest first.
    let (newest, oldest) = (&changes[0], &changes[1]);
    assert_eq!(Some(newest), updated.change.as_ref());
    assert_eq!(Some(oldest), added.change.as_ref());
    assert!(newest.id > oldest.id);
    assert_eq!(oldest.writer, Writer::Cli);
    assert_eq!(newest.writer, Writer::Mcp);
    assert_eq!(oldest.file, "user");
    assert_eq!(oldest.action, "deploy");
    assert_eq!(oldest.before, "");
    assert_eq!(oldest.after, DEPLOY);
    assert_eq!(newest.before, DEPLOY);
    assert_eq!(newest.after, DEPLOY.replace("\"Deploy\"", "\"Ship\""));
    assert!(newest.time.ends_with('Z'), "{}", newest.time);

    // One JSON file per change.
    let files = fs::read_dir(fixture.folder.path().join("changes"))
        .unwrap()
        .count();
    assert_eq!(files, 2);
}

#[test]
fn changes_filter_by_action_and_record_the_repo_file_path() {
    let fixture = Fixture::new();
    let store = fixture.store();
    store.add(&Target::User, Writer::Cli, DEPLOY).unwrap();
    store
        .add(
            &fixture.repo_target(),
            Writer::Cli,
            "[[action]]\nid = \"lint\"\nlabel = \"Lint\"\ncommand = \"make lint\"\n",
        )
        .unwrap();

    let lint = store.changes(Some("lint"));
    assert_eq!(lint.len(), 1);
    assert_eq!(
        lint[0].file,
        fixture.repo_path().display().to_string().replace('\\', "/")
    );
}

#[test]
fn only_the_last_100_changes_are_kept() {
    let fixture = Fixture::new();
    let store = fixture.store();
    store.add(&Target::User, Writer::Cli, DEPLOY).unwrap();
    for n in 0..101 {
        store
            .update(
                &Target::User,
                Writer::Cli,
                "deploy",
                &[set("timeout", &(n + 1).to_string())],
            )
            .unwrap();
    }
    let changes = store.changes(None);
    assert_eq!(changes.len(), 100);
    assert!(changes.iter().all(|change| !change.before.is_empty()));
    assert!(changes[0].after.contains("timeout = 101"));
}

#[test]
fn undo_puts_the_entry_back_and_records_the_undo() {
    let fixture = Fixture::new();
    let store = fixture.store();
    store.add(&Target::User, Writer::Cli, DEPLOY).unwrap();
    let update = store
        .update(
            &Target::User,
            Writer::Cli,
            "deploy",
            &[set("label", "\"Ship\"")],
        )
        .unwrap()
        .change
        .unwrap();

    let undone = store.undo(&update.id, Writer::Cli).unwrap();

    assert_eq!(fixture.user_text(), DEPLOY);
    assert_eq!(undone.action.unwrap().label, "Deploy");
    let changes = store.changes(None);
    assert_eq!(changes.len(), 3);
    assert_eq!(changes[0].undoes.as_deref(), Some(update.id.as_str()));
    assert_eq!(changes[0].before, update.after);
    assert_eq!(changes[0].after, update.before);
}

#[test]
fn undoing_a_creation_removes_the_action_and_undoing_a_removal_brings_it_back() {
    let fixture = Fixture::new();
    let store = fixture.store();
    let created = store
        .add(&Target::User, Writer::Cli, DEPLOY)
        .unwrap()
        .change
        .unwrap();
    let undone = store.undo(&created.id, Writer::Cli).unwrap();
    assert_eq!(fixture.user_text(), "");
    assert!(undone.action.is_none());

    store.add(&Target::User, Writer::Cli, DEPLOY).unwrap();
    let removed = store
        .remove(&Target::User, Writer::Cli, "deploy")
        .unwrap()
        .change
        .unwrap();
    assert_eq!(removed.after, "");
    store.undo(&removed.id, Writer::Cli).unwrap();
    assert_eq!(fixture.user_text(), DEPLOY);
}

#[test]
fn undo_is_refused_when_the_action_changed_since_naming_the_newer_change() {
    let fixture = Fixture::new();
    let store = fixture.store();
    let created = store
        .add(&Target::User, Writer::Cli, DEPLOY)
        .unwrap()
        .change
        .unwrap();
    let newer = store
        .update(
            &Target::User,
            Writer::Cli,
            "deploy",
            &[set("label", "\"Ship\"")],
        )
        .unwrap()
        .change
        .unwrap();

    let error = store.undo(&created.id, Writer::Cli).unwrap_err();

    assert!(matches!(error, WriteError::Refused(_)), "{error}");
    assert!(error.to_string().contains(&newer.id), "{error}");
    assert_eq!(
        fixture.user_text(),
        DEPLOY.replace("\"Deploy\"", "\"Ship\"")
    );
}

#[test]
fn undo_is_refused_after_a_hand_edit() {
    let fixture = Fixture::new();
    let store = fixture.store();
    let created = store
        .add(&Target::User, Writer::Cli, DEPLOY)
        .unwrap()
        .change
        .unwrap();
    let edited = DEPLOY.replace("make deploy", "make deploy-now");
    fs::write(fixture.user_file(), &edited).unwrap();

    let error = store.undo(&created.id, Writer::Cli).unwrap_err();

    assert!(matches!(error, WriteError::Refused(_)), "{error}");
    assert!(error.to_string().contains("by hand"), "{error}");
    assert_eq!(fixture.user_text(), edited);
}

#[test]
fn undo_ignores_formatting_only_differences() {
    let fixture = Fixture::new();
    let store = fixture.store();
    let created = store
        .add(&Target::User, Writer::Cli, DEPLOY)
        .unwrap()
        .change
        .unwrap();
    fs::write(
        fixture.user_file(),
        "[[action]]\nid = \"deploy\"   # mine\ncommand = 'make deploy'\nlabel = \"Deploy\"\n",
    )
    .unwrap();
    store.undo(&created.id, Writer::Cli).unwrap();
    assert_eq!(fixture.user_text(), "");
}

#[test]
fn undo_of_an_unknown_change_is_refused() {
    let fixture = Fixture::new();
    let error = fixture.store().undo("12345", Writer::Cli).unwrap_err();
    assert!(matches!(error, WriteError::Refused(_)), "{error}");
}

fn trust_repo_file(fixture: &Fixture, text: &str) {
    fs::write(fixture.repo_path(), text).unwrap();
    let mut history = TrustHistory::default();
    history.trust(&hash_repo_file(text.as_bytes()), text);
    save_trust_history(&fixture.state_file(), "common-dir", &history).unwrap();
}

#[test]
fn a_write_to_a_trusted_repo_file_keeps_it_trusted() {
    let fixture = Fixture::new();
    trust_repo_file(&fixture, DEPLOY);
    let store = fixture.store();

    let written = store
        .update(
            &fixture.repo_target(),
            Writer::Cli,
            "deploy",
            &[set("label", "\"Ship\"")],
        )
        .unwrap();

    let content = fs::read_to_string(fixture.repo_path()).unwrap();
    let history = load_trust_history(&fixture.state_file(), "common-dir");
    assert_eq!(
        history.trust_of(&hash_repo_file(content.as_bytes())),
        Trust::Trusted
    );
    assert_eq!(history.latest_trusted.as_deref(), Some(content.as_str()));
    // The older trusted hash stays, so switching back to it doesn't ask again.
    assert_eq!(
        history.trust_of(&hash_repo_file(DEPLOY.as_bytes())),
        Trust::Trusted
    );
    let action = written.action.unwrap();
    assert_eq!(action.label, "Ship");
    assert!(!action.untrusted);

    // An undo is a write too.
    let change = written.change.unwrap();
    store.undo(&change.id, Writer::Cli).unwrap();
    let history = load_trust_history(&fixture.state_file(), "common-dir");
    assert_eq!(history.latest_trusted.as_deref(), Some(DEPLOY));
}

#[test]
fn a_write_to_an_untrusted_repo_file_does_not_trust_it() {
    let fixture = Fixture::new();
    fs::write(fixture.repo_path(), DEPLOY).unwrap();
    let store = fixture.store();
    let written = store
        .update(
            &fixture.repo_target(),
            Writer::Cli,
            "deploy",
            &[set("label", "\"Ship\"")],
        )
        .unwrap();
    let content = fs::read_to_string(fixture.repo_path()).unwrap();
    let history = load_trust_history(&fixture.state_file(), "common-dir");
    assert_eq!(
        history.trust_of(&hash_repo_file(content.as_bytes())),
        Trust::Untrusted
    );
    assert!(written.action.unwrap().untrusted);
}

#[test]
fn the_unreviewed_mark_follows_the_latest_change_of_the_action() {
    let fixture = Fixture::new();
    let store = fixture.store();
    store.add(&Target::User, Writer::Mcp, DEPLOY).unwrap();
    assert!(store.unreviewed("deploy"));
    store
        .update(
            &Target::User,
            Writer::Cli,
            "deploy",
            &[set("label", "\"Ship\"")],
        )
        .unwrap();
    assert!(!store.unreviewed("deploy"));
    assert!(!store.unreviewed("builtin.push"));
}
