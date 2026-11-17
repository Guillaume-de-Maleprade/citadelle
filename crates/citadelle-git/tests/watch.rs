mod support;

use std::path::{Path, PathBuf};

use citadelle_git::Repo;
use citadelle_git::watch::{Change, WatchSet};
use support::TestRepo;

/// A path under one of the repo's folders, written the way Windows hands
/// watcher events over (backslashes).
fn event_path(folder: &str, rel: &str) -> PathBuf {
    PathBuf::from(format!("{folder}/{rel}").replace('/', std::path::MAIN_SEPARATOR_STR))
}

#[test]
fn a_linked_worktree_watches_its_tree_and_the_shared_git_dir() {
    let main = TestRepo::new();
    main.commit("first");
    let parent = tempfile::tempdir().unwrap();
    let linked = parent.path().join("feature");
    main.git(&[
        "worktree",
        "add",
        "-q",
        "-b",
        "feature",
        linked.to_str().unwrap(),
    ]);

    let repo = Repo::open(&linked).unwrap();
    let set = WatchSet::new(&repo);

    assert_eq!(
        set.folders(),
        vec![PathBuf::from(&repo.root), PathBuf::from(&repo.common_dir)]
    );
    let classify = |folder: &str, rel: &str| set.classify(&event_path(folder, rel));
    assert_eq!(classify(&repo.git_dir, "index"), Some(Change::Index));
    assert_eq!(classify(&repo.git_dir, "HEAD"), Some(Change::Refs));
    assert_eq!(
        classify(&repo.common_dir, "refs/heads/main"),
        Some(Change::Refs)
    );
    assert_eq!(classify(&repo.common_dir, "index"), None);
    assert_eq!(classify(&repo.common_dir, "objects/ab/cd"), None);
    assert_eq!(classify(&repo.root, "src/a.rs"), Some(Change::WorkingTree));
    assert!(Path::new(&repo.git_dir).is_dir());
}

#[test]
fn a_plain_repo_watches_one_folder() {
    let repo = TestRepo::new();
    let opened = Repo::open(repo.path()).unwrap();

    assert_eq!(
        WatchSet::new(&opened).folders(),
        vec![PathBuf::from(&opened.root)]
    );
}
