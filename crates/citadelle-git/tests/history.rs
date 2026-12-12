mod support;

use citadelle_git::{Commit, HistoryOrder, HistoryScope, RefChip, Repo};
use support::TestRepo;

fn subjects(repo: &Repo, skip: usize, limit: usize) -> Vec<String> {
    repo.history_page(&HistoryScope::default(), HistoryOrder::Default, skip, limit)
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
        .history_page(&HistoryScope::default(), HistoryOrder::Default, 0, 500)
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
        repo.history_page(&HistoryScope::default(), HistoryOrder::Default, 0, 500)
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
fn a_page_without_files_is_the_full_page_with_no_file_counts() {
    let fixture = files_history();
    let repo = Repo::open(fixture.path()).unwrap();
    for order in [
        HistoryOrder::Default,
        HistoryOrder::Topo,
        HistoryOrder::FirstParent,
    ] {
        let full = repo
            .history_page(&HistoryScope::of(fixture.every_ref()), order, 0, 500)
            .unwrap();

        let (quick, _) = repo
            .history_page_without_files(&HistoryScope::of(fixture.every_ref()), order, 0, 500)
            .unwrap();

        let no_files: Vec<Commit> = full.into_iter().map(|c| Commit { files: 0, ..c }).collect();
        assert_eq!(quick, no_files, "{order:?}");
    }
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
        .history_page(&HistoryScope::default(), HistoryOrder::Default, 0, 500)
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
        subjects_in(&repo, &HistoryScope::default(), HistoryOrder::Default),
        ["Merge branch 'side'", "S2", "M2", "S1", "M1", "A"]
    );
    let topo = subjects_in(&repo, &HistoryScope::default(), HistoryOrder::Topo);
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
        .history_page(&HistoryScope::default(), HistoryOrder::Topo, 0, 500)
        .unwrap();

    assert_eq!(page[0].parents, [rev("main^1"), rev("main^2")]);
    assert!(page.last().unwrap().parents.is_empty());
}

#[test]
fn a_set_scope_shows_exactly_its_tips_plus_head_in_every_order() {
    let fixture = TestRepo::new();
    fixture.commit("base");
    fixture.git(&["checkout", "-q", "-b", "feature/x"]);
    fixture.commit("on feature");
    fixture.git(&["checkout", "-q", "-b", "hidden", "main"]);
    fixture.commit("on hidden");
    fixture.git(&["checkout", "-q", "--detach", "main"]);
    fixture.commit("tagged");
    fixture.git(&["tag", "v1"]);
    fixture.git(&["update-ref", "refs/remotes/origin/main", "v1"]);
    fixture.git(&["checkout", "-q", "--detach", "main"]);
    fixture.commit("detached HEAD");
    let repo = Repo::open(fixture.path()).unwrap();
    let scope = HistoryScope::of(["refs/heads/feature/x", "refs/tags/v1"]);

    for order in [HistoryOrder::Topo, HistoryOrder::FirstParent] {
        let mut shown = subjects_in(&repo, &scope, order);
        shown.sort();
        assert_eq!(
            shown,
            ["base", "detached HEAD", "on feature", "tagged"],
            "{order:?}"
        );
    }
}

#[test]
fn a_scope_larger_than_a_windows_command_line_keeps_its_last_tip() {
    let fixture = TestRepo::new();
    fixture.commit("base");
    fixture.git(&["checkout", "-qb", "topic"]);
    fixture.commit("tip");
    fixture.git(&["checkout", "-q", "main"]);
    let repo = Repo::open(fixture.path()).unwrap();
    // Repeat one long ref to cross 32K without creating thousands of tags.
    let tag = "v".repeat(160);
    fixture.git(&["tag", &tag]);
    let mut tips = vec![format!("refs/tags/{tag}"); 200];
    tips.push("refs/heads/topic".into());
    let scope = HistoryScope::of(tips);

    for order in [HistoryOrder::Default, HistoryOrder::FirstParent] {
        let mut subjects = subjects_in(&repo, &scope, order);
        subjects.sort();
        assert_eq!(subjects, ["base", "tip"]);
        let (quick, _) = repo
            .history_page_without_files(&scope, order, 0, 10)
            .unwrap();
        assert!(quick.iter().any(|c| c.subject == "tip"));
    }
    let tip = fixture.git(&["rev-parse", "topic"]);
    assert_eq!(
        repo.hiding_merges(&scope, tip.trim()).unwrap(),
        Some(vec![])
    );
}

#[test]
fn a_set_scope_ignores_a_tip_deleted_since_it_was_resolved() {
    let fixture = TestRepo::new();
    fixture.commit("base");
    let repo = Repo::open(fixture.path()).unwrap();
    let scope = HistoryScope::of(["refs/heads/gone"]);

    for order in [HistoryOrder::Topo, HistoryOrder::FirstParent] {
        assert_eq!(subjects_in(&repo, &scope, order), ["base"], "{order:?}");
    }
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

#[test]
fn head_follows_a_branch_alias_to_its_branch() {
    let fixture = TestRepo::new();
    fixture.commit("first");
    fixture.git(&["symbolic-ref", "refs/heads/alias", "refs/heads/main"]);
    fixture.git(&["symbolic-ref", "HEAD", "refs/heads/alias"]);
    let repo = Repo::open(fixture.path()).unwrap();

    assert_eq!(repo.head().unwrap(), Some("main".to_owned()));
}
