mod support;

use citadelle_git::{FileStatus, LineKind, Repo, WorkingDirChanges, ZoneFile};
use support::TestRepo;

fn changes(fixture: &TestRepo) -> WorkingDirChanges {
    Repo::open(fixture.path())
        .unwrap()
        .working_dir_changes()
        .unwrap()
}

fn paths(files: &[ZoneFile]) -> Vec<&str> {
    files.iter().map(|file| file.diff.path.as_str()).collect()
}

#[test]
fn a_split_file_shows_in_both_zones_and_untracked_files_in_unstaged() {
    let fixture = TestRepo::new();
    fixture.write("split.txt", "one\n");
    fixture.write("z.txt", "z\n");
    fixture.commit_all("base");
    fixture.write("split.txt", "two\n");
    fixture.git(&["add", "split.txt"]);
    fixture.write("split.txt", "three\n");
    fixture.write("z.txt", "zz\n");
    fixture.write("dir/new ünï.txt", "a\nb\n");

    let changes = changes(&fixture);

    // Sorted by path, the same rule in both zones (spec §16.1).
    assert_eq!(
        paths(&changes.unstaged),
        ["dir/new ünï.txt", "split.txt", "z.txt"]
    );
    assert_eq!(paths(&changes.staged), ["split.txt"]);

    let untracked = &changes.unstaged[0];
    assert!(untracked.untracked);
    assert_eq!(untracked.diff.status, FileStatus::Added);
    assert_eq!((untracked.diff.added, untracked.diff.removed), (2, 0));
    let lines = &untracked.diff.hunks[0].lines;
    assert_eq!(lines.len(), 2);
    assert!(lines.iter().all(|line| line.kind == LineKind::Added));
    assert_eq!(lines[1].text, "b");

    let unstaged_split = &changes.unstaged[1];
    assert!(!unstaged_split.untracked);
    assert_eq!(unstaged_split.diff.hunks[0].lines[0].text, "two");
    assert_eq!(unstaged_split.diff.hunks[0].lines[1].text, "three");
    assert_eq!(changes.staged[0].diff.hunks[0].lines[1].text, "two");
}

#[test]
fn a_staged_rename_is_one_entry_and_a_repo_without_commits_stages_as_added() {
    let fixture = TestRepo::new();
    fixture.write("first.txt", "first\n");
    fixture.git(&["add", "first.txt"]);

    // No commit yet: the index holds added files.
    let unborn = changes(&fixture);
    assert_eq!(paths(&unborn.staged), ["first.txt"]);
    assert_eq!(unborn.staged[0].diff.status, FileStatus::Added);

    fixture.write("old.txt", "a\nb\nc\nd\n");
    fixture.commit_all("base");
    fixture.git(&["mv", "old.txt", "new.txt"]);

    let staged = changes(&fixture).staged;
    assert_eq!(paths(&staged), ["new.txt"]);
    assert_eq!(staged[0].diff.status, FileStatus::Renamed);
    assert_eq!(staged[0].diff.old_path.as_deref(), Some("old.txt"));
}

#[test]
fn binary_files_carry_their_sizes() {
    let fixture = TestRepo::new();
    fixture.write_bytes("logo.bin", &[0u8; 10]);
    fixture.commit_all("base");
    fixture.write_bytes("logo.bin", &[0u8; 25]);
    fixture.write_bytes("new.bin", &[1, 0, 2]);

    let unstaged = changes(&fixture).unstaged;

    let sizes = |file: &ZoneFile| file.diff.binary.map(|b| (b.old_size, b.new_size));
    assert_eq!(paths(&unstaged), ["logo.bin", "new.bin"]);
    assert_eq!(sizes(&unstaged[0]), Some((Some(10), Some(25))));
    assert_eq!(sizes(&unstaged[1]), Some((None, Some(3))));
    assert!(unstaged[1].untracked);
}

#[test]
fn conflicted_files_stay_out_of_both_zones() {
    let fixture = TestRepo::new();
    fixture.write("f.txt", "a\n");
    fixture.write("g.txt", "g\n");
    fixture.commit_all("base");
    fixture.git(&["checkout", "-q", "-b", "other"]);
    fixture.write("f.txt", "b\n");
    fixture.commit_all("other");
    fixture.git(&["checkout", "-q", "main"]);
    fixture.write("f.txt", "c\n");
    fixture.commit_all("main");
    let _ = std::process::Command::new("git")
        .args(["merge", "-q", "other"])
        .current_dir(fixture.path())
        .output();
    fixture.write("g.txt", "changed\n");

    let changes = changes(&fixture);

    // The Conflicted group (spec §24.4) comes with operations in progress.
    assert_eq!(paths(&changes.unstaged), ["g.txt"]);
    assert_eq!(changes.unstaged[0].diff.hunks[0].lines[1].text, "changed");
    assert!(changes.staged.is_empty());
}
