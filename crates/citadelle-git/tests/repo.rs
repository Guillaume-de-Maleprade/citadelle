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
