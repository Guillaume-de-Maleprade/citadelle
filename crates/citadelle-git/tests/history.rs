mod support;

use citadelle_git::{Commit, HistoryOrder, HistoryScope, RefChip, Repo};
use support::TestRepo;

fn subjects(repo: &Repo, skip: usize, limit: usize) -> Vec<String> {
    repo.history_page(&HistoryScope::Head, HistoryOrder::Default, skip, limit)
        .unwrap()
        .into_iter()
        .map(|c| c.subject)
        .collect()
}

#[test]
fn lists_head_history_newest_first_with_its_branch() {
    let fixture = TestRepo::new();
    fixture.commit("first");
    fixture.commit("second: with ünïcode, \"quotes\" and $dollar");
    let repo = Repo::open(fixture.path()).unwrap();

    let page = repo
        .history_page(&HistoryScope::Head, HistoryOrder::Default, 0, 500)
        .unwrap();

    assert_eq!(page.len(), 2);
    assert_eq!(
        page[0].subject,
        "second: with ünïcode, \"quotes\" and $dollar"
    );
    assert_eq!(page[0].author_name, "Test Author");
    assert_eq!(page[0].sha, fixture.git(&["rev-parse", "HEAD"]).trim());
    assert_eq!(
        page[0].refs,
        vec![RefChip::Local {
            name: "main".into(),
            head: true
        }]
    );
    assert_eq!(page[1].subject, "first");
    assert!(page[1].refs.is_empty());
}

#[test]
fn reads_one_page_at_a_time() {
    let fixture = TestRepo::new();
    for subject in ["one", "two", "three", "four"] {
        fixture.commit(subject);
    }
    let repo = Repo::open(fixture.path()).unwrap();

    assert_eq!(subjects(&repo, 0, 2), ["four", "three"]);
    assert_eq!(subjects(&repo, 2, 2), ["two", "one"]);
    assert!(subjects(&repo, 4, 2).is_empty());
}

#[test]
fn a_repo_without_commits_has_an_empty_history() {
    let fixture = TestRepo::new();
    let repo = Repo::open(fixture.path()).unwrap();

    assert!(
        repo.history_page(&HistoryScope::Head, HistoryOrder::Default, 0, 500)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn the_head_scope_follows_head_not_other_branches() {
    let fixture = TestRepo::new();
    fixture.commit("on main");
    fixture.git(&["checkout", "-q", "-b", "feature/x"]);
    fixture.commit("on feature");
    fixture.git(&["checkout", "-q", "main"]);
    let repo = Repo::open(fixture.path()).unwrap();

    assert_eq!(subjects(&repo, 0, 500), ["on main"]);
}

#[test]
fn a_page_without_files_then_its_file_counts_make_the_full_page() {
    let fixture = files_history();
    let repo = Repo::open(fixture.path()).unwrap();
    for order in [
        HistoryOrder::Default,
        HistoryOrder::Topo,
        HistoryOrder::FirstParent,
    ] {
        let full = repo
            .history_page(&HistoryScope::All, order, 0, 500)
            .unwrap();

        let quick = repo
            .history_page_without_files(&HistoryScope::All, order, 0, 500)
            .unwrap()
            .commits;
        assert!(quick.iter().all(|commit| commit.files == 0));
        let shas: Vec<String> = quick.iter().map(|commit| commit.sha.clone()).collect();
        let counts = repo.file_counts(&shas).unwrap();

        let filled: Vec<_> = quick
            .into_iter()
            .zip(&counts)
            .map(|(commit, count)| {
                assert_eq!(commit.sha, count.sha);
                Commit {
                    files: count.files,
                    ..commit
                }
            })
            .collect();
        assert_eq!(filled, full, "{order:?}");
    }
    assert!(repo.file_counts(&[]).unwrap().is_empty());
    assert!(repo.file_counts(&["--all".to_owned()]).is_err());
}

/// Adds, an empty commit, a rename, and a merge of a side branch.
fn files_history() -> TestRepo {
    let fixture = TestRepo::new();
    fixture.write("a.txt", "a");
    fixture.commit_all("add a");
    fixture.commit("empty");
    fixture.git(&["mv", "a.txt", "b.txt"]);
    fixture.commit_all("rename a");
    fixture.git(&["checkout", "-q", "-b", "side"]);
    fixture.write("x.txt", "x");
    fixture.write("y.txt", "y");
    fixture.commit_all("side work");
    fixture.git(&["checkout", "-q", "main"]);
    fixture.write("z.txt", "z");
    fixture.commit_all("main work");
    fixture.git(&["merge", "-q", "--no-ff", "--no-edit", "side"]);
    fixture
}

#[test]
fn counts_files_against_the_first_parent_with_renames_once() {
    let fixture = files_history();
    let repo = Repo::open(fixture.path()).unwrap();

    let page = repo
        .history_page(&HistoryScope::Head, HistoryOrder::Default, 0, 500)
        .unwrap();
    let counts: Vec<(&str, u32)> = page
        .iter()
        .map(|commit| (commit.subject.as_str(), commit.files))
        .collect();

    assert_eq!(
        counts,
        [
            ("Merge branch 'side'", 2),
            ("main work", 1),
            ("side work", 2),
            ("rename a", 1),
            ("empty", 0),
            ("add a", 1),
        ]
    );
    assert!(page[0].head);
    assert!(page[1..].iter().all(|commit| !commit.head));
}

/// Two lines of history whose commit dates interleave: `main` A, M1, M2 and
/// `side` S1, S2 forked from A, then merged into `main`.
fn interleaved_history() -> TestRepo {
    let fixture = TestRepo::new();
    fixture.commit_at("A", 1_700_000_000);
    fixture.git(&["branch", "side"]);
    fixture.commit_at("M1", 1_700_000_020);
    fixture.git(&["checkout", "-q", "side"]);
    fixture.commit_at("S1", 1_700_000_030);
    fixture.git(&["checkout", "-q", "main"]);
    fixture.commit_at("M2", 1_700_000_040);
    fixture.git(&["checkout", "-q", "side"]);
    fixture.commit_at("S2", 1_700_000_050);
    fixture.git(&["checkout", "-q", "main"]);
    fixture.git(&["merge", "-q", "--no-ff", "--no-edit", "side"]);
    fixture
}

fn subjects_in(repo: &Repo, scope: &HistoryScope, order: HistoryOrder) -> Vec<String> {
    repo.history_page(scope, order, 0, 500)
        .unwrap()
        .into_iter()
        .map(|c| c.subject)
        .collect()
}

#[test]
fn default_order_interleaves_lines_by_date_and_topo_order_keeps_them_apart() {
    let fixture = interleaved_history();
    let repo = Repo::open(fixture.path()).unwrap();

    assert_eq!(
        subjects_in(&repo, &HistoryScope::Head, HistoryOrder::Default),
        ["Merge branch 'side'", "S2", "M2", "S1", "M1", "A"]
    );
    let topo = subjects_in(&repo, &HistoryScope::Head, HistoryOrder::Topo);
    let at = |subject: &str| topo.iter().position(|s| s == subject).unwrap();
    assert_eq!(topo.len(), 6);
    assert_eq!(at("S2") + 1, at("S1"));
    assert_eq!(at("M2") + 1, at("M1"));
    assert_eq!(at("A"), 5);
}

#[test]
fn gives_each_commit_its_parents() {
    let fixture = interleaved_history();
    let repo = Repo::open(fixture.path()).unwrap();
    let rev = |name: &str| fixture.git(&["rev-parse", name]).trim().to_owned();

    let page = repo
        .history_page(&HistoryScope::Head, HistoryOrder::Topo, 0, 500)
        .unwrap();

    assert_eq!(page[0].parents, [rev("main^1"), rev("main^2")]);
    assert!(page.last().unwrap().parents.is_empty());
}

#[test]
fn the_all_branches_scope_shows_every_branch_remote_branch_and_tag() {
    let fixture = TestRepo::new();
    fixture.commit("base");
    fixture.git(&["checkout", "-q", "-b", "feature/x"]);
    fixture.commit("on feature");
    fixture.git(&["checkout", "-q", "main"]);
    let remote_only = {
        fixture.git(&["checkout", "-q", "--detach"]);
        fixture.commit("on the remote");
        fixture.git(&["rev-parse", "HEAD"]).trim().to_owned()
    };
    fixture.git(&["update-ref", "refs/remotes/origin/main", &remote_only]);
    fixture.git(&["checkout", "-q", "--detach", "main"]);
    fixture.commit("tagged");
    fixture.git(&["tag", "v1"]);
    fixture.git(&["checkout", "-q", "--detach", "main"]);
    fixture.commit("detached HEAD");
    let repo = Repo::open(fixture.path()).unwrap();

    let mut all = subjects_in(&repo, &HistoryScope::All, HistoryOrder::Topo);
    all.sort();

    assert_eq!(
        all,
        [
            "base",
            "detached HEAD",
            "on feature",
            "on the remote",
            "tagged"
        ]
    );
}

#[test]
fn writes_a_commit_graph_unless_the_repo_turns_them_off() {
    let fixture = TestRepo::new();
    fixture.commit("first");
    let repo = Repo::open(fixture.path()).unwrap();
    assert!(!repo.has_commit_graph());

    repo.write_commit_graph().unwrap();

    assert!(repo.has_commit_graph());
    let off = TestRepo::new();
    off.commit("first");
    off.git(&["config", "core.commitGraph", "false"]);
    let repo = Repo::open(off.path()).unwrap();
    repo.write_commit_graph().unwrap();
    assert!(!repo.has_commit_graph());
}
