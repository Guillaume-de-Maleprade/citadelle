mod support;

use citadelle_git::{BinarySizes, FileStatus, LineKind, RefChip, Repo};
use support::TestRepo;

#[test]
fn reads_the_header_of_a_merge_commit() {
    let fixture = TestRepo::new();
    let base = fixture.commit_all("base");
    fixture.git(&["checkout", "-q", "-b", "feature"]);
    let feature = fixture.commit_all("on feature");
    fixture.git(&["checkout", "-q", "main"]);
    fixture.git(&[
        "merge",
        "-q",
        "--no-ff",
        "-m",
        "Merge feature\n\nWith a body: ünïcode.",
        "feature",
    ]);
    fixture.git(&["tag", "v1"]);
    let merge = fixture.git(&["rev-parse", "HEAD"]).trim().to_owned();
    let repo = Repo::open(fixture.path()).unwrap();

    let details = repo.commit_details(&merge).unwrap();

    assert_eq!(details.sha, merge);
    assert_eq!(details.parents, [base, feature]);
    assert_eq!(details.subject, "Merge feature");
    assert_eq!(details.message, "Merge feature\n\nWith a body: ünïcode.");
    assert_eq!(details.author.name, "Test Author");
    assert_eq!(details.author.email, "test@example.com");
    assert_eq!(details.committer.name, "Test Author");
    assert!(details.committer.time > 0);
    assert_eq!(
        details.refs,
        vec![
            RefChip::Local {
                name: "main".into(),
                head: true
            },
            RefChip::Tag { name: "v1".into() },
        ]
    );
    // Against the first parent: the merge brought nothing but empty commits.
    assert!(details.files.is_empty());
}

#[test]
fn shows_a_root_commit_as_added_files() {
    let fixture = TestRepo::new();
    fixture.write("src/main.rs", "fn main() {}\nprintln!();\n");
    let sha = fixture.commit_all("first");
    let repo = Repo::open(fixture.path()).unwrap();

    let files = repo.commit_details(&sha).unwrap().files;

    assert_eq!(files.len(), 1);
    assert_eq!(files[0].status, FileStatus::Added);
    assert_eq!(files[0].path, "src/main.rs");
    assert_eq!((files[0].added, files[0].removed), (2, 0));
    assert_eq!(files[0].hunks[0].lines[1].text, "println!();");
}

#[test]
fn diffs_a_modified_file_with_three_lines_of_context() {
    let fixture = TestRepo::new();
    let lines: Vec<String> = (1..=20).map(|n| format!("line {n}")).collect();
    fixture.write("notes.txt", &(lines.join("\r\n") + "\r\n"));
    fixture.commit_all("first");
    let mut changed = lines.clone();
    changed[9] = "line ten".into();
    fixture.write("notes.txt", &(changed.join("\r\n") + "\r\n"));
    let sha = fixture.commit_all("second");
    let repo = Repo::open(fixture.path()).unwrap();

    let files = repo.commit_details(&sha).unwrap().files;

    assert_eq!(files.len(), 1);
    let file = &files[0];
    assert_eq!(file.status, FileStatus::Modified);
    assert_eq!((file.added, file.removed), (1, 1));
    assert_eq!(file.hunks.len(), 1);
    let hunk = &file.hunks[0];
    assert!(
        hunk.header.starts_with("@@ -7,7 +7,7 @@"),
        "{}",
        hunk.header
    );
    let kinds: Vec<LineKind> = hunk.lines.iter().map(|l| l.kind).collect();
    use LineKind::{Added, Context, Removed};
    assert_eq!(
        kinds,
        [
            Context, Context, Context, Removed, Added, Context, Context, Context
        ]
    );
    assert_eq!(hunk.lines[3].text, "line 10");
    assert_eq!(hunk.lines[3].old_line, Some(10));
    assert_eq!(hunk.lines[4].text, "line ten");
    assert_eq!(hunk.lines[4].new_line, Some(10));
}

#[test]
fn shows_a_rename_as_one_entry() {
    let fixture = TestRepo::new();
    let content: String = (1..=10).map(|n| format!("row {n}\n")).collect();
    fixture.write("old name.txt", &content);
    fixture.commit_all("first");
    std::fs::remove_file(fixture.path().join("old name.txt")).unwrap();
    fixture.write("dir/new 'name' $é.txt", &content);
    let sha = fixture.commit_all("rename");
    let repo = Repo::open(fixture.path()).unwrap();

    let files = repo.commit_details(&sha).unwrap().files;

    assert_eq!(files.len(), 1);
    assert_eq!(files[0].status, FileStatus::Renamed);
    assert_eq!(files[0].old_path.as_deref(), Some("old name.txt"));
    assert_eq!(files[0].path, "dir/new 'name' $é.txt");
    assert_eq!((files[0].added, files[0].removed), (0, 0));
}

#[test]
fn shows_binary_files_with_their_sizes_and_no_lines() {
    let fixture = TestRepo::new();
    fixture.write_bytes("logo.png", &[0u8; 12 * 1024]);
    fixture.write("keep.txt", "keep\n");
    fixture.commit_all("first");
    fixture.write_bytes("logo.png", &[1u8; 14 * 1024]);
    fixture.write_bytes("new.bin", &[0u8, 1, 2, 3]);
    std::fs::remove_file(fixture.path().join("keep.txt")).unwrap();
    let sha = fixture.commit_all("second");
    let repo = Repo::open(fixture.path()).unwrap();

    let files = repo.commit_details(&sha).unwrap().files;

    let file = |path: &str| files.iter().find(|f| f.path == path).unwrap();
    assert_eq!(files.len(), 3);
    assert_eq!(
        file("logo.png").binary,
        Some(BinarySizes {
            old_size: Some(12 * 1024),
            new_size: Some(14 * 1024)
        })
    );
    assert!(file("logo.png").hunks.is_empty());
    assert_eq!(
        file("new.bin").binary,
        Some(BinarySizes {
            old_size: None,
            new_size: Some(4)
        })
    );
    assert_eq!(file("keep.txt").status, FileStatus::Deleted);
    assert_eq!(file("keep.txt").binary, None);
    assert_eq!(file("keep.txt").removed, 1);
}

#[test]
fn keeps_files_after_a_type_change_in_step() {
    let fixture = TestRepo::new();
    fixture.write("a.txt", "a\n");
    fixture.write("link", "target text\n");
    fixture.write("z.txt", "z\n");
    fixture.commit_all("first");
    // Turn `link` into a symlink through the index, so no filesystem symlink is needed.
    let target = fixture
        .git(&["hash-object", "-w", "a.txt"])
        .trim()
        .to_owned();
    fixture.git(&[
        "update-index",
        "--cacheinfo",
        &format!("120000,{target},link"),
    ]);
    fixture.write("z.txt", "z\nzz\n");
    fixture.git(&["add", "z.txt"]);
    fixture.git(&["commit", "-q", "-m", "type change"]);
    let sha = fixture.git(&["rev-parse", "HEAD"]).trim().to_owned();
    let repo = Repo::open(fixture.path()).unwrap();

    let files = repo.commit_details(&sha).unwrap().files;

    assert_eq!(files.len(), 2);
    assert_eq!(files[0].status, FileStatus::TypeChanged);
    assert_eq!(files[0].path, "link");
    assert_eq!(files[1].path, "z.txt");
    assert_eq!((files[1].added, files[1].removed), (1, 0));
}

#[test]
fn an_unknown_sha_is_an_error() {
    let fixture = TestRepo::new();
    fixture.commit("first");
    let repo = Repo::open(fixture.path()).unwrap();

    assert!(repo.commit_details("--output=evil").is_err());
    assert!(repo.commit_details("0123456789abcdef").is_err());
}
