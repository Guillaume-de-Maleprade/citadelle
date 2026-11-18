//! Unreviewed actions (spec §32.2): an action whose latest config change came
//! over MCP is unreviewed, derived from the change history; reviewing it in
//! the window records a `review` change, which clears the mark.

use std::fs;

use citadelle_core::{ConfigStore, FieldChange, RepoFile, Target, WriteError, Writer};
use tempfile::TempDir;

const DEPLOY: &str = "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make deploy\"\n";

fn set(field: &str, value: &str) -> FieldChange {
    FieldChange::Set {
        field: field.to_owned(),
        value: value.to_owned(),
    }
}

fn store() -> (TempDir, ConfigStore) {
    let folder = tempfile::tempdir().unwrap();
    let store = ConfigStore::new(folder.path());
    (folder, store)
}

#[test]
fn reviewing_an_unreviewed_action_records_a_review_change_and_clears_the_mark() {
    let (folder, store) = store();
    store.add(&Target::User, Writer::Mcp, DEPLOY).unwrap();

    let review = store.review("deploy").unwrap().expect("a review change");

    assert_eq!(review.writer, Writer::Review);
    assert_eq!(review.action, "deploy");
    assert_eq!(review.file, "user");
    assert_eq!(review.before, review.after);
    assert!(!store.unreviewed("deploy"));
    assert_eq!(store.changes(Some("deploy"))[0].id, review.id);
    // The config itself is untouched.
    assert_eq!(
        fs::read_to_string(folder.path().join("config.toml")).unwrap(),
        DEPLOY
    );
}

#[test]
fn reviewing_an_action_that_is_not_unreviewed_records_nothing() {
    let (_folder, store) = store();
    store.add(&Target::User, Writer::Cli, DEPLOY).unwrap();

    assert!(store.review("deploy").unwrap().is_none());
    assert!(store.review("builtin.push").unwrap().is_none());
    assert_eq!(store.changes(Some("deploy")).len(), 1);
}

#[test]
fn the_agent_change_can_still_be_undone_after_a_review() {
    let (folder, store) = store();
    store.add(&Target::User, Writer::Cli, DEPLOY).unwrap();
    let agent = store
        .update(
            &Target::User,
            Writer::Mcp,
            "deploy",
            &[set("label", "\"Ship\"")],
        )
        .unwrap()
        .change
        .unwrap();
    store.review("deploy").unwrap().unwrap();

    store.undo(&agent.id, Writer::Editor).unwrap();

    assert_eq!(
        fs::read_to_string(folder.path().join("config.toml")).unwrap(),
        DEPLOY
    );
}

#[test]
fn a_review_itself_cannot_be_undone() {
    let (_folder, store) = store();
    store.add(&Target::User, Writer::Mcp, DEPLOY).unwrap();
    let review = store.review("deploy").unwrap().unwrap();

    let error = store.undo(&review.id, Writer::Editor).unwrap_err();

    assert!(matches!(error, WriteError::Refused(_)), "{error}");
    assert!(error.to_string().contains("review"), "{error}");
}

#[test]
fn an_editor_no_op_without_a_captured_config_change_keeps_the_mark() {
    let (_folder, store) = store();
    store.add(&Target::User, Writer::Mcp, DEPLOY).unwrap();

    let written = store
        .update(
            &Target::User,
            Writer::Editor,
            "deploy",
            &[set("label", "\"Deploy\"")],
        )
        .unwrap();

    assert!(store.unreviewed("deploy"));
    assert!(written.change.is_none());
}

#[test]
fn an_editor_write_supersedes_an_mcp_write_and_a_cli_no_op_does_not() {
    let (_folder, store) = store();
    store.add(&Target::User, Writer::Mcp, DEPLOY).unwrap();
    store
        .update(
            &Target::User,
            Writer::Cli,
            "deploy",
            &[set("label", "\"Deploy\"")],
        )
        .unwrap();
    assert!(store.unreviewed("deploy"));

    store
        .update(
            &Target::User,
            Writer::Editor,
            "deploy",
            &[set("label", "\"Ship\"")],
        )
        .unwrap();
    assert!(!store.unreviewed("deploy"));
    assert_eq!(store.changes(Some("deploy"))[0].writer, Writer::Editor);
}

#[test]
fn a_review_of_an_old_config_change_leaves_the_new_one_unreviewed() {
    let (_folder, store) = store();
    let old = store
        .add(&Target::User, Writer::Mcp, DEPLOY)
        .unwrap()
        .change
        .unwrap();
    let new = store
        .update(
            &Target::User,
            Writer::Mcp,
            "deploy",
            &[set("label", "\"Ship\"")],
        )
        .unwrap()
        .change
        .unwrap();

    store.review_config_change(old).unwrap();

    assert_eq!(store.unreviewed_changes(None), [new]);
}

#[test]
fn history_recovers_an_mcp_write_interrupted_after_replacing_the_config() {
    let (folder, store) = store();
    let change = store
        .add(&Target::User, Writer::Mcp, DEPLOY)
        .unwrap()
        .change
        .unwrap();
    let history = folder.path().join("changes");
    let committed = history.join(format!("{}.json", change.id));
    let pending = history.join(format!("{}.pending", change.id));
    fs::rename(&committed, &pending).unwrap();
    fs::write(
        folder.path().join("config.toml"),
        format!("{DEPLOY}\n[[action]]\nid = \"lint\"\nlabel = \"Lint\"\ncommand = \"make lint\"\n"),
    )
    .unwrap();

    assert_eq!(store.unreviewed_changes(None), [change]);
    assert!(committed.is_file());
    assert!(!pending.exists());
}

#[test]
fn undoing_the_latest_edit_enables_undo_of_the_previous_edit() {
    let (_folder, store) = store();
    let created = store
        .add(&Target::User, Writer::Cli, DEPLOY)
        .unwrap()
        .change
        .unwrap();
    let updated = store
        .update(
            &Target::User,
            Writer::Cli,
            "deploy",
            &[set("label", "\"Ship\"")],
        )
        .unwrap()
        .change
        .unwrap();

    store.undo(&updated.id, Writer::Editor).unwrap();
    assert!(
        store
            .history("deploy")
            .iter()
            .any(|entry| entry.change.id == created.id && entry.undoable)
    );
    assert!(
        store
            .undo(&created.id, Writer::Editor)
            .unwrap()
            .action
            .is_none()
    );
}

#[test]
fn every_unreviewed_action_is_listed_by_id() {
    let (_folder, store) = store();
    store.add(&Target::User, Writer::Mcp, DEPLOY).unwrap();
    store
        .add(
            &Target::User,
            Writer::Mcp,
            "[[action]]\nid = \"lint\"\nlabel = \"Lint\"\ncommand = \"make lint\"\n",
        )
        .unwrap();
    store.review("lint").unwrap();
    store
        .update(
            &Target::User,
            Writer::Mcp,
            "builtin.push",
            &[set("confirm", "true")],
        )
        .unwrap();

    let ids: Vec<String> = store.unreviewed_actions().into_iter().collect();

    assert_eq!(ids, ["builtin.push", "deploy"]);
}

fn repo_target(folder: &TempDir, name: &str) -> Target {
    let root = folder.path().join(name);
    fs::create_dir_all(&root).unwrap();
    Target::Repo(RepoFile {
        path: root.join(".citadelle.toml"),
        trust_key: name.to_owned(),
    })
}

fn repo_path(target: &Target) -> &std::path::Path {
    &target.repo_file().unwrap().path
}

#[test]
fn a_newer_change_in_the_other_file_supersedes_an_agent_change() {
    let (folder, store) = store();
    let repo = repo_target(&folder, "repo");
    store.add(&Target::User, Writer::Mcp, DEPLOY).unwrap();
    assert_eq!(store.unreviewed_changes(Some(repo_path(&repo))).len(), 1);

    store
        .update(&repo, Writer::Editor, "deploy", &[set("label", "\"Ship\"")])
        .unwrap();

    assert!(store.unreviewed_changes(Some(repo_path(&repo))).is_empty());
}

#[test]
fn an_agent_change_after_a_change_in_the_other_file_is_pending() {
    let (folder, store) = store();
    let repo = repo_target(&folder, "repo");
    store.add(&Target::User, Writer::Cli, DEPLOY).unwrap();
    store
        .update(&repo, Writer::Editor, "deploy", &[set("label", "\"Ship\"")])
        .unwrap();

    let agent = store
        .update(
            &Target::User,
            Writer::Mcp,
            "deploy",
            &[set("command", "\"make ship\"")],
        )
        .unwrap()
        .change
        .unwrap();

    assert_eq!(store.unreviewed_changes(Some(repo_path(&repo))), [agent]);
}

#[test]
fn a_change_in_a_repo_file_that_is_not_open_does_not_count() {
    let (folder, store) = store();
    let open = repo_target(&folder, "open");
    let other = repo_target(&folder, "other");
    let agent = store
        .add(&Target::User, Writer::Mcp, DEPLOY)
        .unwrap()
        .change
        .unwrap();
    store
        .update(
            &other,
            Writer::Editor,
            "deploy",
            &[set("label", "\"Ship\"")],
        )
        .unwrap();

    assert_eq!(store.unreviewed_changes(Some(repo_path(&open))), [agent]);
    assert!(store.unreviewed_changes(Some(repo_path(&other))).is_empty());
}
