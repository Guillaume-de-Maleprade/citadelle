//! Unreviewed actions (spec §32.2): an action whose latest config change came
//! over MCP is unreviewed, derived from the change history; reviewing it in
//! the window records a `review` change, which clears the mark.

use std::fs;

use citadelle_core::{ConfigStore, FieldChange, Target, WriteError, Writer};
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

    store.undo(&agent.id, Writer::Form).unwrap();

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

    let error = store.undo(&review.id, Writer::Form).unwrap_err();

    assert!(matches!(error, WriteError::Refused(_)), "{error}");
    assert!(error.to_string().contains("review"), "{error}");
}

#[test]
fn saving_from_the_editor_clears_the_mark_even_when_nothing_changed() {
    let (_folder, store) = store();
    store.add(&Target::User, Writer::Mcp, DEPLOY).unwrap();

    let written = store
        .update(
            &Target::User,
            Writer::Form,
            "deploy",
            &[set("label", "\"Deploy\"")],
        )
        .unwrap();

    assert!(!store.unreviewed("deploy"));
    assert_eq!(written.change.unwrap().writer, Writer::Review);
}

#[test]
fn a_change_from_the_editor_clears_the_mark_and_a_cli_no_op_does_not() {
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
            Writer::Form,
            "deploy",
            &[set("label", "\"Ship\"")],
        )
        .unwrap();
    assert!(!store.unreviewed("deploy"));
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
