//! The repo fingerprint (spec §23.6): window focus skips its full refresh
//! when nothing a view shows changed since the window lost focus.

mod support;

use citadelle_git::Repo;
use support::TestRepo;

fn print(fixture: &TestRepo) -> String {
    Repo::open(fixture.path()).unwrap().fingerprint().unwrap()
}

fn base() -> TestRepo {
    let fixture = TestRepo::new();
    fixture.write("a.txt", "a\n");
    fixture.commit_all("base");
    fixture
}

#[test]
fn stays_the_same_when_nothing_changed() {
    let fixture = base();
    fixture.write("a.txt", "edited\n");
    assert_eq!(print(&fixture), print(&fixture));
}

#[test]
fn changes_with_a_new_commit_or_branch() {
    let fixture = base();
    let before = print(&fixture);
    fixture.git(&["branch", "side"]);
    let branched = print(&fixture);
    assert_ne!(before, branched);
    fixture.write("b.txt", "b\n");
    fixture.commit_all("second");
    assert_ne!(branched, print(&fixture));
}

#[test]
fn changes_when_an_already_modified_file_changes_again() {
    let fixture = base();
    fixture.write("a.txt", "one\n");
    let before = print(&fixture);
    // Same status line, new content and size.
    fixture.write("a.txt", "one two\n");
    assert_ne!(before, print(&fixture));
}

#[test]
fn changes_with_staging_and_untracked_files() {
    let fixture = base();
    let clean = print(&fixture);
    fixture.write("new.txt", "new\n");
    let untracked = print(&fixture);
    assert_ne!(clean, untracked);
    fixture.git(&["add", "new.txt"]);
    assert_ne!(untracked, print(&fixture));
}

#[test]
fn changes_when_head_moves_to_another_branch() {
    let fixture = base();
    fixture.git(&["branch", "side"]);
    let before = print(&fixture);
    fixture.git(&["switch", "-q", "side"]);
    assert_ne!(before, print(&fixture));
}
