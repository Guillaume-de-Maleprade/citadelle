mod support;

use citadelle_git::Repo;
use support::TestRepo;

#[test]
fn stash_writes_apply_pop_and_drop_the_requested_entry() {
    use citadelle_git::TreeWrite;
    let repo = TestRepo::new();
    repo.git(&["config", "core.autocrlf", "false"]);
    repo.write("a.txt", "base\n");
    repo.commit_all("base");
    repo.write("a.txt", "saved\n");
    repo.git(&["stash", "push", "-m", "saved"]);
    let opened = Repo::open(repo.path()).unwrap();
    opened
        .tree_write(TreeWrite::ApplyStash, "stash@{0}")
        .unwrap();
    assert_eq!(
        std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
        "saved\n"
    );
    assert_eq!(opened.branch_tree().unwrap().stashes.len(), 1);
    repo.git(&["restore", "a.txt"]);
    opened.tree_write(TreeWrite::PopStash, "stash@{0}").unwrap();
    assert!(opened.branch_tree().unwrap().stashes.is_empty());
    repo.git(&["stash", "push", "-m", "again"]);
    opened
        .tree_write(TreeWrite::DropStash, "stash@{0}")
        .unwrap();
    assert!(opened.branch_tree().unwrap().stashes.is_empty());
    assert!(opened.tree_write(TreeWrite::DropStash, "--all").is_err());
}

#[test]
fn an_unborn_repo_has_an_empty_snapshot() {
    let repo = TestRepo::new();
    let snapshot = Repo::open(repo.path()).unwrap().branch_tree().unwrap();
    assert!(snapshot.refs.is_empty());
    assert!(snapshot.stashes.is_empty());
}

#[test]
fn checkout_is_blocked_during_an_operation_but_snapshot_remains_available() {
    use citadelle_git::TreeWrite;
    let repo = TestRepo::new();
    let sha = repo.commit_all("base");
    repo.git(&["tag", "v1"]);
    std::fs::write(repo.path().join(".git/MERGE_HEAD"), sha).unwrap();
    let opened = Repo::open(repo.path()).unwrap();
    assert!(
        opened
            .switch_branch("main")
            .unwrap_err()
            .to_string()
            .contains("operation in progress")
    );
    assert!(
        opened
            .tree_write(TreeWrite::CheckoutTag, "v1")
            .unwrap_err()
            .to_string()
            .contains("operation in progress")
    );
    assert_eq!(opened.branch_tree().unwrap().refs.len(), 2);
}

#[test]
fn remote_checkout_creates_tracking_branch_then_reuses_it_and_tag_checkout_detaches() {
    use citadelle_git::TreeWrite;
    let repo = TestRepo::new();
    let first = repo.commit_all("first");
    repo.git(&["config", "remote.upstream.url", "."]);
    repo.git(&[
        "config",
        "remote.upstream.fetch",
        "+refs/heads/*:refs/remotes/upstream/*",
    ]);
    repo.git(&["update-ref", "refs/remotes/upstream/feature/x", &first]);
    repo.git(&["tag", "v1"]);
    let opened = Repo::open(repo.path()).unwrap();
    opened
        .tree_write(TreeWrite::CheckoutRemote, "upstream/feature/x")
        .unwrap();
    assert_eq!(opened.head().unwrap().as_deref(), Some("feature/x"));
    assert_eq!(
        repo.git(&["rev-parse", "--symbolic-full-name", "@{u}"])
            .trim(),
        "refs/remotes/upstream/feature/x"
    );
    opened.switch_branch("main").unwrap();
    opened
        .tree_write(TreeWrite::CheckoutRemote, "upstream/feature/x")
        .unwrap();
    opened.tree_write(TreeWrite::CheckoutTag, "v1").unwrap();
    assert_eq!(opened.head().unwrap(), None);
    assert_eq!(repo.git(&["rev-parse", "HEAD"]).trim(), first);
    opened.tree_write(TreeWrite::DeleteTag, "v1").unwrap();
    assert!(
        opened
            .branch_tree()
            .unwrap()
            .refs
            .iter()
            .all(|r| r.name != "v1")
    );
}

#[test]
fn a_scope_tip_is_unambiguous_when_a_tag_shares_its_name() {
    let repo = TestRepo::new();
    let first = repo.commit_all("first");
    repo.git(&["tag", "main", &first]);
    let tip = repo.commit_all("second");
    let page = Repo::open(repo.path())
        .unwrap()
        .history_page(
            &citadelle_git::HistoryScope::of(["refs/heads/main"]),
            citadelle_git::HistoryOrder::Default,
            0,
            500,
        )
        .unwrap();
    assert_eq!(page[0].sha, tip);
}

#[test]
fn snapshot_lists_branch_tips_peeled_tags_tracking_counts_and_stashes() {
    let repo = TestRepo::new();
    let first = repo.commit_all("first");
    repo.git(&["config", "remote.origin.url", "."]);
    repo.git(&[
        "config",
        "remote.origin.fetch",
        "+refs/heads/*:refs/remotes/origin/*",
    ]);
    repo.git(&["update-ref", "refs/remotes/origin/main", &first]);
    repo.git(&[
        "symbolic-ref",
        "refs/remotes/origin/HEAD",
        "refs/remotes/origin/main",
    ]);
    repo.git(&["branch", "--set-upstream-to=origin/main", "main"]);
    let tip = repo.commit_all("second");
    repo.git(&["tag", "-a", "v1", "-m", "release", &first]);
    repo.write("stash.txt", "saved work\n");
    repo.git(&["stash", "push", "-u", "-m", "saved work"]);
    let snapshot = Repo::open(repo.path()).unwrap().branch_tree().unwrap();
    let main = snapshot
        .refs
        .iter()
        .find(|r| r.full_name == "refs/heads/main")
        .unwrap();
    assert_eq!(
        (&main.sha, main.current, main.ahead, main.behind),
        (&tip, true, 1, 0)
    );
    assert_eq!(
        snapshot.refs.iter().find(|r| r.name == "v1").unwrap().sha,
        first
    );
    assert_eq!(
        snapshot
            .refs
            .iter()
            .filter(|r| r.kind == citadelle_git::TreeRefKind::Remote)
            .count(),
        1
    );
    assert_eq!(snapshot.stashes[0].name, "stash@{0}");
    assert!(snapshot.stashes[0].subject.contains("saved work"));
}

/// The main branch the snapshot finds, as a full ref name.
fn main_of(repo: &TestRepo) -> Option<String> {
    Repo::open(repo.path()).unwrap().branch_tree().unwrap().main
}

#[test]
fn main_is_the_local_twin_of_the_branch_origin_head_points_to() {
    let repo = TestRepo::new();
    let first = repo.commit_all("first");
    repo.git(&["branch", "develop"]);
    repo.git(&["update-ref", "refs/remotes/origin/develop", &first]);
    repo.git(&[
        "symbolic-ref",
        "refs/remotes/origin/HEAD",
        "refs/remotes/origin/develop",
    ]);
    assert_eq!(main_of(&repo).as_deref(), Some("refs/heads/develop"));
}

#[test]
fn main_is_the_remote_branch_when_origin_head_has_no_local_twin() {
    let repo = TestRepo::new();
    let first = repo.commit_all("first");
    repo.git(&["update-ref", "refs/remotes/origin/trunk", &first]);
    repo.git(&[
        "symbolic-ref",
        "refs/remotes/origin/HEAD",
        "refs/remotes/origin/trunk",
    ]);
    assert_eq!(main_of(&repo).as_deref(), Some("refs/remotes/origin/trunk"));
}

#[test]
fn main_falls_back_to_local_main_then_master_then_none() {
    let repo = TestRepo::new();
    repo.commit_all("first");
    assert_eq!(main_of(&repo).as_deref(), Some("refs/heads/main"));
    repo.git(&["branch", "-m", "master"]);
    assert_eq!(main_of(&repo).as_deref(), Some("refs/heads/master"));
    repo.git(&["branch", "-m", "work"]);
    assert_eq!(main_of(&repo), None);
}
