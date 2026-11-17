mod support;

use citadelle_git::{Repo, WorkingDirCounts};
use support::TestRepo;

fn counts(fixture: &TestRepo) -> WorkingDirCounts {
    Repo::open(fixture.path())
        .unwrap()
        .working_dir_counts()
        .unwrap()
}

#[test]
fn a_clean_repo_has_no_changes() {
    let fixture = TestRepo::new();
    fixture.write("a.txt", "a\n");
    fixture.git(&["add", "a.txt"]);
    fixture.commit("add a");

    assert_eq!(
        counts(&fixture),
        WorkingDirCounts {
            unstaged: 0,
            staged: 0
        }
    );
}

#[test]
fn counts_unstaged_untracked_and_staged_files() {
    let fixture = TestRepo::new();
    fixture.write("tracked.txt", "one\n");
    fixture.write("split.txt", "one\n");
    fixture.git(&["add", "."]);
    fixture.commit("base");

    fixture.write("tracked.txt", "two\n");
    fixture.write("dir with space/new ünï.txt", "new\n");
    fixture.write("dir with space/other.txt", "new\n");
    fixture.write("staged.txt", "staged\n");
    fixture.git(&["add", "staged.txt"]);
    fixture.write("split.txt", "two\n");
    fixture.git(&["add", "split.txt"]);
    fixture.write("split.txt", "three\n");

    // Unstaged: tracked.txt, split.txt and the two untracked files, each on
    // its own (no folder roll-up). Staged: staged.txt and split.txt.
    assert_eq!(
        counts(&fixture),
        WorkingDirCounts {
            unstaged: 4,
            staged: 2
        }
    );
}

#[test]
fn a_staged_rename_counts_once() {
    let fixture = TestRepo::new();
    fixture.write("old.txt", "content\n");
    fixture.git(&["add", "."]);
    fixture.commit("base");
    fixture.git(&["mv", "old.txt", "new.txt"]);

    assert_eq!(
        counts(&fixture),
        WorkingDirCounts {
            unstaged: 0,
            staged: 1
        }
    );
}

#[test]
fn a_repo_without_commits_counts_its_files() {
    let fixture = TestRepo::new();
    fixture.write("a.txt", "a\n");
    fixture.write("b.txt", "b\n");
    fixture.git(&["add", "a.txt"]);

    assert_eq!(
        counts(&fixture),
        WorkingDirCounts {
            unstaged: 1,
            staged: 1
        }
    );
}
