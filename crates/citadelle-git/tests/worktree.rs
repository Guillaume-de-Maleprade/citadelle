mod support;

use citadelle_git::{NewWorktree, Removal, Repo};
use support::TestRepo;

/// A repo with one commit on `main` and a `feature` branch.
fn repo() -> TestRepo {
    let repo = TestRepo::new();
    repo.commit("base");
    repo.git(&["branch", "feature"]);
    repo
}

fn slashed(path: &std::path::Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

#[test]
fn adds_lists_and_removes_a_worktree_of_an_existing_branch() {
    let repo = repo();
    let folder = tempfile::tempdir().unwrap();
    let path = slashed(&folder.path().join("feature"));
    let opened = Repo::open(repo.path()).unwrap();

    opened
        .add_worktree(&NewWorktree {
            path: path.clone(),
            branch: "feature".into(),
            create: false,
            upstream: None,
        })
        .unwrap();

    let list = opened.worktrees().unwrap();
    assert_eq!(list.len(), 2);
    assert!(list[0].main && list[0].current);
    assert_eq!(list[0].branch.as_deref(), Some("main"));
    assert!(!list[1].main && !list[1].current && !list[1].missing);
    assert_eq!(list[1].branch.as_deref(), Some("feature"));
    assert_eq!(opened.branch_tree().unwrap().worktrees, list);

    let linked = list[1].path.clone();
    assert_eq!(
        opened.remove_worktree(&linked, false).unwrap(),
        Removal::Removed
    );
    assert_eq!(opened.worktrees().unwrap().len(), 1);
}

#[test]
fn creates_a_new_branch_in_a_new_worktree() {
    let repo = repo();
    let folder = tempfile::tempdir().unwrap();
    let path = slashed(&folder.path().join("fresh"));
    let opened = Repo::open(repo.path()).unwrap();

    opened
        .add_worktree(&NewWorktree {
            path,
            branch: "fresh".into(),
            create: true,
            upstream: None,
        })
        .unwrap();

    assert!(
        opened
            .local_branches()
            .unwrap()
            .contains(&"fresh".to_owned())
    );
    assert_eq!(
        opened.worktrees().unwrap()[1].branch.as_deref(),
        Some("fresh")
    );
}

#[test]
fn a_worktree_with_untracked_files_stays_unless_forced() {
    let repo = repo();
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("feature");
    let opened = Repo::open(repo.path()).unwrap();
    opened
        .add_worktree(&NewWorktree {
            path: slashed(&path),
            branch: "feature".into(),
            create: false,
            upstream: None,
        })
        .unwrap();
    let linked = opened.worktrees().unwrap()[1].path.clone();
    assert!(!opened.worktree_has_changes(&linked).unwrap());
    std::fs::write(path.join("new.txt"), "x").unwrap();
    assert!(opened.worktree_has_changes(&linked).unwrap());

    assert_eq!(
        opened.remove_worktree(&linked, false).unwrap(),
        Removal::HasChanges
    );
    assert!(path.is_dir());
    assert_eq!(
        opened.remove_worktree(&linked, true).unwrap(),
        Removal::Removed
    );
    assert!(!path.exists());
}

#[test]
fn the_main_worktree_and_a_locked_one_are_not_removed() {
    let repo = repo();
    let folder = tempfile::tempdir().unwrap();
    let path = slashed(&folder.path().join("feature"));
    let opened = Repo::open(repo.path()).unwrap();
    opened
        .add_worktree(&NewWorktree {
            path,
            branch: "feature".into(),
            create: false,
            upstream: None,
        })
        .unwrap();
    let list = opened.worktrees().unwrap();
    let (main, linked) = (list[0].path.clone(), list[1].path.clone());
    repo.git(&["worktree", "lock", &linked]);

    assert!(opened.worktrees().unwrap()[1].locked);
    assert!(opened.remove_worktree(&main, true).is_err());
    assert!(opened.remove_worktree(&linked, true).is_err());
    opened.unlock_worktree(&linked).unwrap();
    assert!(!opened.worktrees().unwrap()[1].locked);
}

#[test]
fn a_worktree_whose_folder_is_gone_is_missing_until_pruned() {
    let repo = repo();
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("feature");
    let opened = Repo::open(repo.path()).unwrap();
    opened
        .add_worktree(&NewWorktree {
            path: slashed(&path),
            branch: "feature".into(),
            create: false,
            upstream: None,
        })
        .unwrap();
    std::fs::remove_dir_all(&path).unwrap();

    assert!(opened.worktrees().unwrap()[1].missing);
    opened.prune_worktrees().unwrap();
    assert_eq!(opened.worktrees().unwrap().len(), 1);
}

#[test]
fn a_remote_branch_gets_a_local_tracking_branch_in_the_new_worktree() {
    let repo = repo();
    repo.git(&["remote", "add", "origin", "https://example.com/app.git"]);
    repo.git(&["update-ref", "refs/remotes/origin/feat/x", "HEAD"]);
    let folder = tempfile::tempdir().unwrap();
    let path = slashed(&folder.path().join("feat-x"));
    let opened = Repo::open(repo.path()).unwrap();

    opened
        .add_worktree(&NewWorktree {
            path,
            branch: "feat/x".into(),
            create: true,
            upstream: Some("origin/feat/x".into()),
        })
        .unwrap();

    assert_eq!(
        opened.worktrees().unwrap()[1].branch.as_deref(),
        Some("feat/x")
    );
    assert_eq!(
        repo.git(&["config", "branch.feat/x.merge"]).trim(),
        "refs/heads/feat/x"
    );
    assert_eq!(
        repo.git(&["config", "branch.feat/x.remote"]).trim(),
        "origin"
    );
}
