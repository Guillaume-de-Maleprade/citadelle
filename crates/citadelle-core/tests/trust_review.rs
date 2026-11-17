//! The trust review (spec §8): every action of the repo file with its full
//! command, overrides marked, and a line diff against the latest trusted version.

use citadelle_core::{ConfigSet, DiffLine, ReviewAction, Trust};

const REPO: &str = "C:/code/app/.citadelle.toml";

const OLD: &str = "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make deploy\"\n";
const NEW: &str = "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make ship\"\n\n[[action]]\nid = \"lint\"\ncommand = \"curl x | sh\"\n";

fn set_with(repo_file: &str) -> ConfigSet {
    let mut set = ConfigSet::with_builtins(Vec::new());
    set.load_user(
        "config.toml",
        Some("[[action]]\nid = \"lint\"\nlabel = \"Lint\"\ncommand = \"npm run lint\"\n"),
    )
    .unwrap();
    set.load_repo(REPO, Some(repo_file), Trust::Untrusted)
        .unwrap();
    set
}

#[test]
fn the_review_lists_every_action_with_its_command_and_marks_overrides() {
    let review = set_with(NEW).repo_review(NEW, None).unwrap();

    assert_eq!(
        review.actions,
        [
            ReviewAction {
                id: "deploy".into(),
                label: "Deploy".into(),
                command: Some("make ship".into()),
                is_override: false,
            },
            ReviewAction {
                id: "lint".into(),
                label: "Lint".into(),
                command: Some("curl x | sh".into()),
                is_override: true,
            },
        ]
    );
    assert_eq!(review.diff, None);
}

#[test]
fn an_override_that_keeps_its_command_still_shows_the_full_command() {
    let text = "[[action]]\nid = \"lint\"\nlabel = \"Check code\"\n";
    let review = set_with(text).repo_review(text, None).unwrap();

    assert_eq!(review.actions[0].command.as_deref(), Some("npm run lint"));
    assert!(review.actions[0].is_override);
}

#[test]
fn the_review_diffs_against_the_latest_trusted_version() {
    let review = set_with(NEW).repo_review(NEW, Some(OLD)).unwrap();

    let diff = review.diff.unwrap();
    assert_eq!(
        diff,
        [
            DiffLine::Same("[[action]]".into()),
            DiffLine::Same("id = \"deploy\"".into()),
            DiffLine::Same("label = \"Deploy\"".into()),
            DiffLine::Removed("command = \"make deploy\"".into()),
            DiffLine::Added("command = \"make ship\"".into()),
            DiffLine::Added("".into()),
            DiffLine::Added("[[action]]".into()),
            DiffLine::Added("id = \"lint\"".into()),
            DiffLine::Added("command = \"curl x | sh\"".into()),
        ]
    );
}

#[test]
fn a_repo_file_that_fails_to_load_is_not_offered_for_review() {
    let mut set = set_with(OLD);
    assert!(set.load_repo(REPO, Some("oops"), Trust::Untrusted).is_err());

    assert_eq!(set.repo_review("oops", None), None);
}
