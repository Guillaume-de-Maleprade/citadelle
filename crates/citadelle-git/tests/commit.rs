//! Committing the Staged zone with the commit box's text (spec §17.1), on real repos.

mod support;

use citadelle_git::Repo;
use support::TestRepo;

fn open(fixture: &TestRepo) -> Repo {
    Repo::open(fixture.path()).unwrap()
}

#[test]
fn commits_only_the_staged_changes_with_the_message_as_written() {
    let fixture = TestRepo::new();
    fixture.write("a.txt", "a\n");
    fixture.write("b.txt", "b\n");
    fixture.commit_all("base");
    fixture.write("a.txt", "changed\n");
    fixture.write("b.txt", "left unstaged\n");
    fixture.git(&["add", "a.txt"]);
    let repo = open(&fixture);

    let message = "Fix the \"quoted\" $HOME path — ünïcode\n\nBody line one.\nBody line two.";
    repo.commit(message).unwrap();

    assert_eq!(
        fixture.git(&["log", "-1", "--format=%B"]).trim_end(),
        message
    );
    assert_eq!(fixture.git(&["rev-list", "--count", "HEAD"]).trim(), "2");
    assert_eq!(
        fixture.git(&["show", "--name-only", "--format=", "HEAD"]),
        "a.txt\n"
    );
    assert_eq!(fixture.git(&["status", "--porcelain"]), " M b.txt\n");
}

#[test]
fn makes_the_first_commit_of_an_unborn_branch() {
    let fixture = TestRepo::new();
    fixture.write("a.txt", "a\n");
    fixture.git(&["add", "a.txt"]);
    let repo = open(&fixture);

    repo.commit("First").unwrap();

    assert_eq!(fixture.git(&["log", "--format=%s"]), "First\n");
}

#[test]
fn refuses_with_git_output_when_nothing_is_staged() {
    let fixture = TestRepo::new();
    fixture.write("a.txt", "a\n");
    fixture.commit_all("base");
    fixture.write("a.txt", "unstaged\n");
    let repo = open(&fixture);

    let error = repo.commit("Nothing to see").unwrap_err().to_string();

    assert!(!error.is_empty());
    assert_eq!(fixture.git(&["rev-list", "--count", "HEAD"]).trim(), "1");
}
