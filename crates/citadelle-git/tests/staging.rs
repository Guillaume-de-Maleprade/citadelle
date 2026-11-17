//! Staging and unstaging on real repos, checked against the index (spec §10.1).

mod support;

use citadelle_git::{HunkPick, Repo, ZoneFile};
use support::TestRepo;

fn open(fixture: &TestRepo) -> Repo {
    Repo::open(fixture.path()).unwrap()
}

/// The index's copy of `path`, byte for byte.
fn index(fixture: &TestRepo, path: &str) -> Vec<u8> {
    let output = std::process::Command::new("git")
        .args(["show", &format!(":{path}")])
        .current_dir(fixture.path())
        .output()
        .unwrap();
    assert!(output.status.success(), "{path} is not in the index");
    output.stdout
}

fn in_index(fixture: &TestRepo, path: &str) -> bool {
    !fixture.git(&["ls-files", "--", path]).is_empty()
}

fn staged_names(fixture: &TestRepo) -> String {
    fixture.git(&["diff", "--cached", "--name-status"])
}

#[test]
fn stages_and_unstages_whole_files_with_odd_names() {
    let fixture = TestRepo::new();
    fixture.write("gone.txt", "x\n");
    fixture.write("kept.txt", "x\n");
    fixture.commit_all("base");
    std::fs::remove_file(fixture.path().join("gone.txt")).unwrap();
    fixture.write("kept.txt", "y\n");
    fixture.write("a[1] ünï.txt", "new\n");
    // Matches `a[1] ünï.txt` as a glob: it must stay unstaged.
    fixture.write("a1 ünï.txt", "other\n");
    let repo = open(&fixture);

    repo.stage_files(&["a[1] ünï.txt".into(), "gone.txt".into(), "kept.txt".into()])
        .unwrap();

    assert_eq!(index(&fixture, "a[1] ünï.txt"), b"new\n");
    assert!(!in_index(&fixture, "a1 ünï.txt"));
    assert!(!in_index(&fixture, "gone.txt"));
    assert_eq!(index(&fixture, "kept.txt"), b"y\n");

    repo.unstage_files(&["gone.txt".into(), "kept.txt".into(), "a[1] ünï.txt".into()])
        .unwrap();

    assert_eq!(staged_names(&fixture), "");
    assert!(!in_index(&fixture, "a[1] ünï.txt"));
}

#[test]
fn stage_all_and_unstage_all_cover_every_file_even_before_the_first_commit() {
    let fixture = TestRepo::new();
    fixture.write("a.txt", "a\n");
    fixture.write("sub/b.txt", "b\n");
    let repo = open(&fixture);

    repo.stage_all().unwrap();
    assert_eq!(staged_names(&fixture), "A\ta.txt\nA\tsub/b.txt\n");

    repo.unstage_all().unwrap();
    assert!(!in_index(&fixture, "a.txt"));
    assert!(!in_index(&fixture, "sub/b.txt"));

    repo.stage_all().unwrap();
    fixture.commit("base");
    fixture.write("a.txt", "changed\n");
    std::fs::remove_file(fixture.path().join("sub/b.txt")).unwrap();
    repo.stage_all().unwrap();
    assert_eq!(staged_names(&fixture), "M\ta.txt\nD\tsub/b.txt\n");

    repo.unstage_all().unwrap();
    assert_eq!(staged_names(&fixture), "");
}

/// Twenty CRLF lines, `line 1` to `line 20`, with these lines replaced.
fn crlf_lines(changes: &[(usize, &str)]) -> String {
    (1..=20)
        .map(|n| {
            let changed = changes.iter().find(|(at, _)| *at == n);
            changed.map_or(format!("line {n}"), |(_, text)| text.to_string()) + "\r\n"
        })
        .collect()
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

#[test]
fn stages_one_hunk_of_a_crlf_file_byte_for_byte() {
    let fixture = TestRepo::new();
    fixture.git(&["config", "core.autocrlf", "false"]);
    fixture.write("notes.txt", &crlf_lines(&[]));
    fixture.commit_all("base");
    fixture.write("notes.txt", &crlf_lines(&[(2, "TWO"), (18, "EIGHTEEN")]));
    let repo = open(&fixture);
    let changes = repo.working_dir_changes().unwrap();
    let notes = file(&changes.unstaged, "notes.txt");
    assert_eq!(notes.diff.hunks.len(), 2);

    repo.stage_hunks("notes.txt", false, &[pick(notes, 1, None)])
        .unwrap();

    assert_eq!(
        index(&fixture, "notes.txt"),
        crlf_lines(&[(18, "EIGHTEEN")]).into_bytes()
    );
}

#[test]
fn stages_lines_picked_across_two_hunks() {
    let fixture = TestRepo::new();
    fixture.write(
        "a.txt",
        &(1..=20).map(|n| format!("{n}\n")).collect::<String>(),
    );
    fixture.commit_all("base");
    let mut lines: Vec<String> = (1..=20).map(|n| n.to_string()).collect();
    lines[1] = "two".into(); // line 2 replaced
    lines.insert(16, "new".into()); // a line added before 17
    fixture.write("a.txt", &(lines.join("\n") + "\n"));
    let repo = open(&fixture);
    let changes = repo.working_dir_changes().unwrap();
    let a = file(&changes.unstaged, "a.txt");
    // First hunk: " 1", "-2", "+two", " 3", " 4", " 5"; second: "+new" in context.
    assert_eq!(a.diff.hunks[0].lines[1].text, "2");
    let added = a.diff.hunks[1]
        .lines
        .iter()
        .position(|line| line.text == "new")
        .unwrap();

    // Pick the removal of "2" (not the "+two") and the added "new".
    repo.stage_hunks(
        "a.txt",
        false,
        &[pick(a, 0, Some(vec![1])), pick(a, 1, Some(vec![added]))],
    )
    .unwrap();

    let mut expected: Vec<String> = (1..=20).map(|n| n.to_string()).collect();
    expected.remove(1);
    expected.insert(15, "new".into());
    assert_eq!(
        String::from_utf8(index(&fixture, "a.txt")).unwrap(),
        expected.join("\n") + "\n"
    );
}

#[test]
fn unstages_lines_and_keeps_the_rest_staged() {
    let fixture = TestRepo::new();
    fixture.write("a.txt", "a\nb\nc\n");
    fixture.commit_all("base");
    fixture.write("a.txt", "a\nB\nc\nd\n");
    fixture.git(&["add", "a.txt"]);
    let repo = open(&fixture);
    let changes = repo.working_dir_changes().unwrap();
    let a = file(&changes.staged, "a.txt");
    // " a", "-b", "+B", " c", "+d": unstage "+d" only.
    assert_eq!(a.diff.hunks[0].lines[4].text, "d");

    repo.unstage_hunks("a.txt", None, &[pick(a, 0, Some(vec![4]))])
        .unwrap();

    assert_eq!(index(&fixture, "a.txt"), b"a\nB\nc\n");
}

#[test]
fn stages_lines_of_an_untracked_file() {
    let fixture = TestRepo::new();
    fixture.commit("base");
    fixture.write("new.txt", "one\ntwo\nthree");
    let repo = open(&fixture);
    let changes = repo.working_dir_changes().unwrap();
    let new = file(&changes.unstaged, "new.txt");

    repo.stage_hunks("new.txt", true, &[pick(new, 0, Some(vec![0, 2]))])
        .unwrap();

    assert_eq!(index(&fixture, "new.txt"), b"one\nthree");
    let changes = repo.working_dir_changes().unwrap();
    // Now a split file: staged as added, the rest unstaged.
    assert!(!file(&changes.unstaged, "new.txt").untracked);
    assert_eq!(file(&changes.staged, "new.txt").diff.added, 2);
}

#[test]
fn unstaging_a_hunk_of_a_renamed_file_keeps_the_rename() {
    let fixture = TestRepo::new();
    let content: String = (1..=10).map(|n| format!("{n}\n")).collect();
    fixture.write("old.txt", &content);
    fixture.commit_all("base");
    fixture.git(&["mv", "old.txt", "new.txt"]);
    fixture.write("new.txt", &content.replace("5\n", "five\n"));
    fixture.git(&["add", "new.txt"]);
    let repo = open(&fixture);
    let changes = repo.working_dir_changes().unwrap();
    let renamed = file(&changes.staged, "new.txt");
    assert_eq!(renamed.diff.old_path.as_deref(), Some("old.txt"));

    repo.unstage_hunks("new.txt", Some("old.txt"), &[pick(renamed, 0, None)])
        .unwrap();

    assert_eq!(
        staged_names(&fixture).lines().next(),
        Some("R100\told.txt\tnew.txt")
    );
    assert_eq!(index(&fixture, "new.txt"), content.into_bytes());
}

#[test]
fn a_hunk_that_changed_on_disk_is_refused_and_the_index_is_untouched() {
    let fixture = TestRepo::new();
    fixture.write("a.txt", "a\nb\nc\n");
    fixture.commit_all("base");
    fixture.write("a.txt", "a\nB\nc\n");
    let repo = open(&fixture);
    let changes = repo.working_dir_changes().unwrap();
    let drawn = pick(file(&changes.unstaged, "a.txt"), 0, None);
    fixture.write("a.txt", "a\nBB\nc\n");

    let error = repo.stage_hunks("a.txt", false, &[drawn]).unwrap_err();

    assert!(error.to_string().contains("changed on disk"));
    assert_eq!(index(&fixture, "a.txt"), b"a\nb\nc\n");
}
