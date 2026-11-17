//! Discarding in the Unstaged zone on real repos, checked against the
//! working tree (spec §16.4).

mod support;

use std::cell::RefCell;
use std::path::{Path, PathBuf};

use citadelle_git::{HunkPick, Repo, ZoneFile};
use support::TestRepo;

/// A repo whose checkouts keep line endings as written, so files compare
/// byte for byte whatever the machine's `core.autocrlf`.
fn fixture() -> TestRepo {
    let fixture = TestRepo::new();
    fixture.git(&["config", "core.autocrlf", "false"]);
    fixture
}

fn open(fixture: &TestRepo) -> Repo {
    Repo::open(fixture.path()).unwrap()
}

fn read(fixture: &TestRepo, path: &str) -> Vec<u8> {
    std::fs::read(fixture.path().join(path)).unwrap()
}

/// A Recycle Bin stand-in: records what it was handed and removes it.
#[derive(Default)]
struct FakeBin {
    binned: RefCell<Vec<PathBuf>>,
}

impl FakeBin {
    fn trash(&self) -> impl Fn(&Path) -> std::io::Result<()> + '_ {
        |path| {
            self.binned.borrow_mut().push(path.to_path_buf());
            std::fs::remove_file(path)
        }
    }
}

#[test]
fn discarding_tracked_files_restores_them_from_the_index() {
    let fixture = fixture();
    fixture.write("a b.txt", "a\n");
    fixture.write("gone.txt", "g\n");
    fixture.commit_all("base");
    fixture.write("a b.txt", "changed\n");
    std::fs::remove_file(fixture.path().join("gone.txt")).unwrap();
    let bin = FakeBin::default();

    open(&fixture)
        .discard_files(&["a b.txt".into(), "gone.txt".into()], &bin.trash())
        .unwrap();

    assert_eq!(read(&fixture, "a b.txt"), b"a\n");
    assert_eq!(read(&fixture, "gone.txt"), b"g\n");
    assert!(bin.binned.borrow().is_empty());
}

#[test]
fn discarding_untracked_files_sends_them_to_the_trash_and_restores_the_rest() {
    let fixture = fixture();
    fixture.write("kept.txt", "k\n");
    fixture.commit_all("base");
    fixture.write("kept.txt", "changed\n");
    fixture.write("new dir/ünï [1].txt", "new\n");
    // Matches `ünï [1].txt` as a glob: it must stay on disk.
    fixture.write("new dir/ünï 1.txt", "other\n");
    let bin = FakeBin::default();

    open(&fixture)
        .discard_files(
            &["kept.txt".into(), "new dir/ünï [1].txt".into()],
            &bin.trash(),
        )
        .unwrap();

    assert_eq!(read(&fixture, "kept.txt"), b"k\n");
    let binned = bin.binned.borrow();
    assert_eq!(binned.len(), 1);
    assert_eq!(
        binned[0].canonicalize().ok(),
        None,
        "the trashed file is gone from disk"
    );
    assert!(binned[0].ends_with("new dir/ünï [1].txt"));
    assert!(
        binned[0].starts_with(fixture.path()) || binned[0].starts_with(fixture.canonical_path())
    );
    assert_eq!(read(&fixture, "new dir/ünï 1.txt"), b"other\n");
}

#[test]
fn a_trash_that_fails_leaves_the_file_on_disk_and_reports_why() {
    let fixture = fixture();
    fixture.commit("base");
    fixture.write("new.txt", "new\n");
    let refuse = |_: &Path| Err(std::io::Error::other("bin is full"));

    let error = open(&fixture)
        .discard_files(&["new.txt".into()], &refuse)
        .unwrap_err();

    assert!(error.to_string().contains("bin is full"));
    assert_eq!(read(&fixture, "new.txt"), b"new\n");
}

fn file<'a>(files: &'a [ZoneFile], path: &str) -> &'a ZoneFile {
    files.iter().find(|file| file.diff.path == path).unwrap()
}

fn pick(file: &ZoneFile, index: usize, lines: Option<Vec<usize>>) -> HunkPick {
    HunkPick {
        index,
        hunk: file.diff.hunks[index].clone(),
        lines,
    }
}

/// `1` to `20`, one per line, with these lines replaced.
fn numbers(changes: &[(usize, &str)], ending: &str) -> String {
    (1..=20)
        .map(|n| {
            let changed = changes.iter().find(|(at, _)| *at == n);
            changed.map_or(n.to_string(), |(_, text)| text.to_string()) + ending
        })
        .collect()
}

#[test]
fn discarding_a_hunk_reverts_it_in_the_working_tree_and_leaves_the_index_alone() {
    let fixture = fixture();
    fixture.write("a.txt", &numbers(&[], "\n"));
    fixture.commit_all("base");
    fixture.write("a.txt", &numbers(&[(2, "two")], "\n"));
    fixture.git(&["add", "a.txt"]);
    fixture.write("a.txt", &numbers(&[(2, "two"), (18, "eighteen")], "\n"));
    let repo = open(&fixture);
    let changes = repo.working_dir_changes().unwrap();
    let a = file(&changes.unstaged, "a.txt");
    assert_eq!(a.diff.hunks.len(), 1);
    let bin = FakeBin::default();

    repo.discard_hunks("a.txt", false, &[pick(a, 0, None)], &bin.trash())
        .unwrap();

    assert_eq!(
        read(&fixture, "a.txt"),
        numbers(&[(2, "two")], "\n").into_bytes()
    );
    let changes = repo.working_dir_changes().unwrap();
    assert!(changes.unstaged.is_empty());
    assert_eq!(file(&changes.staged, "a.txt").diff.added, 1);
}

#[test]
fn discarding_lines_across_two_hunks_keeps_the_lines_not_picked() {
    let fixture = fixture();
    fixture.write("a.txt", &numbers(&[], "\n"));
    fixture.commit_all("base");
    fixture.write("a.txt", &numbers(&[(2, "two"), (18, "eighteen")], "\n"));
    let repo = open(&fixture);
    let changes = repo.working_dir_changes().unwrap();
    let a = file(&changes.unstaged, "a.txt");
    // Each hunk: " ", " ", "-n", "+word", ...; pick "-2" (bring "2" back,
    // keep "two") and "+eighteen" (drop it, without bringing "18" back).
    let line = |hunk: usize, text: &str| {
        a.diff.hunks[hunk]
            .lines
            .iter()
            .position(|line| line.text == text)
            .unwrap()
    };
    let bin = FakeBin::default();

    repo.discard_hunks(
        "a.txt",
        false,
        &[
            pick(a, 0, Some(vec![line(0, "2")])),
            pick(a, 1, Some(vec![line(1, "eighteen")])),
        ],
        &bin.trash(),
    )
    .unwrap();

    let mut expected: Vec<String> = numbers(&[(2, "two")], "\n")
        .lines()
        .map(String::from)
        .collect();
    expected.insert(1, "2".into());
    expected.remove(18);
    assert_eq!(
        String::from_utf8(read(&fixture, "a.txt")).unwrap(),
        expected.join("\n") + "\n"
    );
}

#[test]
fn discarding_a_hunk_keeps_crlf_endings_with_autocrlf_on() {
    let fixture = TestRepo::new();
    fixture.git(&["config", "core.autocrlf", "true"]);
    fixture.write("a.txt", &numbers(&[], "\r\n"));
    fixture.commit_all("base");
    fixture.write("a.txt", &numbers(&[(2, "two"), (18, "eighteen")], "\r\n"));
    let repo = open(&fixture);
    let changes = repo.working_dir_changes().unwrap();
    let a = file(&changes.unstaged, "a.txt");
    let bin = FakeBin::default();

    repo.discard_hunks("a.txt", false, &[pick(a, 1, None)], &bin.trash())
        .unwrap();

    assert_eq!(
        read(&fixture, "a.txt"),
        numbers(&[(2, "two")], "\r\n").into_bytes()
    );
}

#[test]
fn discarding_lines_of_an_untracked_file_removes_them_from_disk() {
    let fixture = fixture();
    fixture.commit("base");
    fixture.write("new.txt", "one\ntwo\nthree");
    let repo = open(&fixture);
    let changes = repo.working_dir_changes().unwrap();
    let new = file(&changes.unstaged, "new.txt");
    let bin = FakeBin::default();

    repo.discard_hunks(
        "new.txt",
        true,
        &[pick(new, 0, Some(vec![1]))],
        &bin.trash(),
    )
    .unwrap();

    assert_eq!(read(&fixture, "new.txt"), b"one\nthree");
    assert!(bin.binned.borrow().is_empty());
}

#[test]
fn discarding_every_line_of_an_untracked_file_sends_it_to_the_trash() {
    let fixture = fixture();
    fixture.commit("base");
    fixture.write("new.txt", "one\ntwo\n");
    let repo = open(&fixture);
    let changes = repo.working_dir_changes().unwrap();
    let new = file(&changes.unstaged, "new.txt");
    let bin = FakeBin::default();

    repo.discard_hunks("new.txt", true, &[pick(new, 0, None)], &bin.trash())
        .unwrap();

    assert_eq!(bin.binned.borrow().len(), 1);
    assert!(!fixture.path().join("new.txt").exists());
}

#[test]
fn a_hunk_that_changed_on_disk_is_refused_and_the_file_is_untouched() {
    let fixture = fixture();
    fixture.write("a.txt", "a\nb\nc\n");
    fixture.commit_all("base");
    fixture.write("a.txt", "a\nB\nc\n");
    let repo = open(&fixture);
    let changes = repo.working_dir_changes().unwrap();
    let drawn = pick(file(&changes.unstaged, "a.txt"), 0, None);
    fixture.write("a.txt", "a\nBB\nc\n");
    let bin = FakeBin::default();

    let error = repo
        .discard_hunks("a.txt", false, &[drawn], &bin.trash())
        .unwrap_err();

    assert!(error.to_string().contains("changed on disk"));
    assert_eq!(read(&fixture, "a.txt"), b"a\nBB\nc\n");
}
