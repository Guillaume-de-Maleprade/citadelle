mod support;

use std::path::Path;

use citadelle_git::{GitError, Repo};
use support::TestRepo;

fn canonical(path: &str) -> std::path::PathBuf {
    Path::new(path).canonicalize().unwrap()
}

#[test]
fn opening_a_subfolder_opens_its_working_tree_root() {
    let repo = TestRepo::new();
    let sub = repo.path().join("src").join("deep");
    std::fs::create_dir_all(&sub).unwrap();

    let opened = Repo::open(&sub).unwrap();

    assert_eq!(canonical(&opened.root), repo.canonical_path());
    assert_eq!(
        canonical(&opened.git_dir),
        repo.canonical_path().join(".git")
    );
    assert_eq!(
        canonical(&opened.common_dir),
        repo.canonical_path().join(".git")
    );
}

#[test]
fn opening_a_folder_outside_any_repo_fails() {
    let dir = tempfile::tempdir().unwrap();

    let error = Repo::open(dir.path()).unwrap_err();

    assert!(matches!(error, GitError::NotARepo(_)), "{error:?}");
    assert_eq!(
        error.to_string(),
        format!("Not a Git repo: {}", dir.path().display())
    );
}

#[test]
fn the_git_on_path_passes_the_startup_check() {
    assert!(citadelle_git::check_git().unwrap().is_supported());
}

#[test]
fn head_is_the_current_branch_even_before_the_first_commit() {
    let repo = TestRepo::new();
    let opened = Repo::open(repo.path()).unwrap();
    assert_eq!(opened.head().unwrap().as_deref(), Some("main"));

    repo.commit("first");
    repo.git(&["switch", "-q", "-c", "feature/x"]);
    assert_eq!(opened.head().unwrap().as_deref(), Some("feature/x"));
}

#[test]
fn a_detached_head_has_no_branch() {
    let repo = TestRepo::new();
    repo.commit("first");
    repo.git(&["switch", "-q", "--detach"]);

    assert_eq!(Repo::open(repo.path()).unwrap().head().unwrap(), None);
}

#[test]
fn the_remote_url_is_the_upstreams_then_origins() {
    let repo = TestRepo::new();
    repo.commit("first");
    let opened = Repo::open(repo.path()).unwrap();
    assert_eq!(opened.remote_url(), None);

    repo.git(&["remote", "add", "origin", "git@github.com:me/repo.git"]);
    assert_eq!(
        opened.remote_url().as_deref(),
        Some("git@github.com:me/repo.git")
    );

    repo.git(&["remote", "add", "fork", "https://example.org/fork.git"]);
    repo.git(&["config", "branch.main.remote", "fork"]);
    assert_eq!(
        opened.remote_url().as_deref(),
        Some("https://example.org/fork.git")
    );
}

#[test]
fn a_leftover_index_lock_is_seen_and_removed() {
    let repo = TestRepo::new();
    let opened = Repo::open(repo.path()).unwrap();
    assert!(!opened.index_lock_left().unwrap());

    std::fs::write(repo.path().join(".git/index.lock"), "").unwrap();
    assert!(opened.index_lock_left().unwrap());

    opened.remove_index_lock().unwrap();
    assert!(!opened.index_lock_left().unwrap());
    assert!(!repo.path().join(".git/index.lock").exists());
}

#[test]
fn local_branches_are_listed_by_name_without_remote_branches() {
    let repo = TestRepo::new();
    repo.commit("first");
    repo.git(&["branch", "feature/x"]);
    repo.git(&["branch", "a-fix"]);
    repo.git(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
    let opened = Repo::open(repo.path()).unwrap();

    let branches = opened.local_branches().unwrap();

    assert_eq!(branches, ["a-fix", "feature/x", "main"]);
}

#[test]
fn an_empty_repo_has_no_local_branches() {
    let repo = TestRepo::new();
    let opened = Repo::open(repo.path()).unwrap();

    assert!(opened.local_branches().unwrap().is_empty());
}
