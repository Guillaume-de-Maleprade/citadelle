//! Merge collapse (spec §14): collapsed pages follow first parents only, a
//! merge's side chains are read when it expands, and a hidden commit names
//! the merges to expand to show it.

mod support;

use citadelle_git::{Commit, HistoryOrder, HistoryScope, Repo, SideChain};
use support::TestRepo;

fn rev(fixture: &TestRepo, name: &str) -> String {
    fixture.git(&["rev-parse", name]).trim().to_owned()
}

fn subjects(commits: &[Commit]) -> Vec<&str> {
    commits.iter().map(|c| c.subject.as_str()).collect()
}

fn collapsed(repo: &Repo, scope: &HistoryScope) -> Vec<String> {
    repo.history_page(scope, HistoryOrder::FirstParent, 0, 500)
        .unwrap()
        .into_iter()
        .map(|c| c.subject)
        .collect()
}

/// `main`: A, B, merge of `f`, C. `f` forked from A: F1, merge of `s`, F2.
/// `s` forked from F1: S1.
fn nested_merges() -> TestRepo {
    let fixture = TestRepo::new();
    fixture.commit("A");
    fixture.git(&["checkout", "-q", "-b", "f"]);
    fixture.commit("F1");
    fixture.git(&["checkout", "-q", "-b", "s"]);
    fixture.commit("S1");
    fixture.git(&["checkout", "-q", "f"]);
    fixture.git(&["merge", "-q", "--no-ff", "-m", "MS", "s"]);
    fixture.commit("F2");
    fixture.git(&["checkout", "-q", "main"]);
    fixture.commit("B");
    fixture.git(&["merge", "-q", "--no-ff", "-m", "MF", "f"]);
    fixture.commit("C");
    fixture
}

#[test]
fn a_collapsed_page_hides_every_commit_a_merge_brought_in_nested_ones_included() {
    let fixture = nested_merges();
    let repo = Repo::open(fixture.path()).unwrap();

    assert_eq!(
        collapsed(&repo, &HistoryScope::default()),
        ["C", "MF", "B", "A"]
    );
}

#[test]
fn a_collapsed_merge_keeps_its_parents_and_its_whole_badge() {
    let fixture = TestRepo::new();
    fixture.commit("A");
    fixture.git(&["checkout", "-q", "-b", "side"]);
    fixture.write("x.txt", "x");
    fixture.commit_all("X");
    fixture.write("y.txt", "y");
    fixture.commit_all("Y");
    fixture.git(&["checkout", "-q", "main"]);
    fixture.git(&["merge", "-q", "--no-ff", "-m", "M", "side"]);
    let repo = Repo::open(fixture.path()).unwrap();

    let page = repo
        .history_page(&HistoryScope::default(), HistoryOrder::FirstParent, 0, 500)
        .unwrap();

    assert_eq!(subjects(&page), ["M", "A"]);
    assert_eq!(
        page[0].parents,
        [rev(&fixture, "main^1"), rev(&fixture, "main^2")]
    );
    assert_eq!(page[0].files, 2);
}

#[test]
fn expanding_opens_one_level_down_to_the_main_line() {
    let fixture = nested_merges();
    let repo = Repo::open(fixture.path()).unwrap();
    let mf = [rev(&fixture, "main~1^1"), rev(&fixture, "main~1^2")];
    let ms = [rev(&fixture, "f~1^1"), rev(&fixture, "f~1^2")];

    let outer = repo.merge_sides(&mf).unwrap();
    let inner = repo.merge_sides(&ms).unwrap();

    assert_eq!(outer.len(), 1);
    assert_eq!(subjects(&outer[0].commits), ["F2", "MS", "F1"]);
    assert_eq!(outer[0].meets, Some(rev(&fixture, "main~3")), "A");
    assert_eq!(inner.len(), 1);
    assert_eq!(subjects(&inner[0].commits), ["S1"]);
    assert_eq!(inner[0].meets, Some(rev(&fixture, "f~2")), "F1");
}

#[test]
fn a_side_chain_rows_carry_the_same_badge_as_a_page() {
    let fixture = TestRepo::new();
    fixture.commit("A");
    fixture.git(&["checkout", "-q", "-b", "side"]);
    fixture.write("x.txt", "x");
    fixture.commit_all("X");
    fixture.git(&["checkout", "-q", "main"]);
    fixture.git(&["merge", "-q", "--no-ff", "-m", "M", "side"]);
    let repo = Repo::open(fixture.path()).unwrap();

    let sides = repo
        .merge_sides(&[rev(&fixture, "main^1"), rev(&fixture, "main^2")])
        .unwrap();

    assert_eq!(sides[0].commits[0].files, 1);
    assert_eq!(sides[0].commits[0].parents, [rev(&fixture, "main^1")]);
}

#[test]
fn a_branch_continued_after_its_merge_is_not_hidden_in_all_branches() {
    let fixture = TestRepo::new();
    fixture.commit("A");
    fixture.git(&["checkout", "-q", "-b", "b"]);
    fixture.commit("B1");
    fixture.commit("B2");
    fixture.git(&["checkout", "-q", "main"]);
    fixture.git(&["merge", "-q", "--no-ff", "-m", "M", "b"]);
    fixture.git(&["checkout", "-q", "b"]);
    fixture.commit("B3");
    fixture.git(&["checkout", "-q", "main"]);
    let repo = Repo::open(fixture.path()).unwrap();

    let mut all = collapsed(&repo, &HistoryScope::of(fixture.every_ref()));
    all.sort();

    assert_eq!(all, ["A", "B1", "B2", "B3", "M"]);
    assert_eq!(collapsed(&repo, &HistoryScope::default()), ["M", "A"]);
    assert_eq!(
        repo.hiding_merges(
            &HistoryScope::of(fixture.every_ref()),
            &rev(&fixture, "b~1")
        )
        .unwrap(),
        Some(vec![])
    );
}

/// `main`: A, merge of `b`, C. `b` forked from A: B1, B2, and was never
/// deleted after its merge.
fn merged_branch_left_in_place() -> TestRepo {
    let fixture = TestRepo::new();
    fixture.commit("A");
    fixture.git(&["checkout", "-q", "-b", "b"]);
    fixture.commit("B1");
    fixture.commit("B2");
    fixture.git(&["checkout", "-q", "main"]);
    fixture.git(&["merge", "-q", "--no-ff", "-m", "M", "b"]);
    fixture.commit("C");
    fixture
}

#[test]
fn a_merged_branch_left_in_place_is_hidden_in_all_branches() {
    let fixture = merged_branch_left_in_place();
    let repo = Repo::open(fixture.path()).unwrap();

    assert_eq!(
        collapsed(&repo, &HistoryScope::of(fixture.every_ref())),
        ["C", "M", "A"]
    );
    assert_eq!(
        repo.hiding_merges(&HistoryScope::of(fixture.every_ref()), &rev(&fixture, "b"))
            .unwrap(),
        Some(vec![rev(&fixture, "main~1")])
    );
}

#[test]
fn a_tag_on_a_merged_side_commit_is_hidden_in_all_branches() {
    let fixture = merged_branch_left_in_place();
    fixture.git(&["tag", "-a", "-m", "on the side", "v1", "b~1"]);
    fixture.git(&["branch", "-q", "-D", "b"]);
    let repo = Repo::open(fixture.path()).unwrap();

    assert_eq!(
        collapsed(&repo, &HistoryScope::of(fixture.every_ref())),
        ["C", "M", "A"]
    );
    assert_eq!(
        repo.hiding_merges(
            &HistoryScope::of(fixture.every_ref()),
            &rev(&fixture, "v1^{commit}")
        )
        .unwrap(),
        Some(vec![rev(&fixture, "main~1")])
    );
}

#[test]
fn the_current_branch_shows_in_all_branches_even_once_merged() {
    let fixture = merged_branch_left_in_place();
    fixture.git(&["checkout", "-q", "b"]);
    let repo = Repo::open(fixture.path()).unwrap();

    let mut all = collapsed(&repo, &HistoryScope::of(fixture.every_ref()));
    all.sort();

    assert_eq!(all, ["A", "B1", "B2", "C", "M"]);
    assert_eq!(
        repo.hiding_merges(
            &HistoryScope::of(fixture.every_ref()),
            &rev(&fixture, "b~1")
        )
        .unwrap(),
        Some(vec![])
    );
}

#[test]
fn an_octopus_merge_hides_and_expands_every_side() {
    let fixture = TestRepo::new();
    fixture.commit("A");
    for side in ["x", "y"] {
        fixture.git(&["checkout", "-q", "-b", side, "main"]);
        fixture.commit(&side.to_uppercase());
    }
    fixture.git(&["checkout", "-q", "main"]);
    fixture.git(&["merge", "-q", "--no-ff", "-m", "O", "x", "y"]);
    let repo = Repo::open(fixture.path()).unwrap();
    let a = rev(&fixture, "main^1");

    let sides = repo
        .merge_sides(&[a.clone(), rev(&fixture, "x"), rev(&fixture, "y")])
        .unwrap();

    assert_eq!(collapsed(&repo, &HistoryScope::default()), ["O", "A"]);
    let found: Vec<(Vec<&str>, Option<String>)> = sides
        .iter()
        .map(|side: &SideChain| (subjects(&side.commits), side.meets.clone()))
        .collect();
    assert_eq!(
        found,
        [(vec!["X"], Some(a.clone())), (vec!["Y"], Some(a.clone()))]
    );
    assert_eq!(
        repo.hiding_merges(&HistoryScope::default(), &rev(&fixture, "y"))
            .unwrap(),
        Some(vec![rev(&fixture, "main")])
    );
}

#[test]
fn a_hidden_commit_names_the_merges_to_expand_outermost_first() {
    let fixture = nested_merges();
    let repo = Repo::open(fixture.path()).unwrap();
    let hiding = |name: &str| {
        repo.hiding_merges(&HistoryScope::default(), &rev(&fixture, name))
            .unwrap()
    };
    let mf = rev(&fixture, "main~1");
    let ms = rev(&fixture, "f~1");

    assert_eq!(hiding("s"), Some(vec![mf.clone(), ms]), "S1");
    assert_eq!(hiding("f~2"), Some(vec![mf.clone()]), "F1");
    assert_eq!(hiding("f"), Some(vec![mf]), "F2");
    assert_eq!(hiding("main~2"), Some(vec![]), "B, on the main line");
    assert_eq!(hiding("main"), Some(vec![]), "C, the tip");
}

#[test]
fn a_commit_outside_the_scope_has_no_merges_to_expand() {
    let fixture = TestRepo::new();
    fixture.commit("A");
    fixture.git(&["checkout", "-q", "-b", "other"]);
    fixture.commit("elsewhere");
    fixture.git(&["checkout", "-q", "main"]);
    let repo = Repo::open(fixture.path()).unwrap();

    assert_eq!(
        repo.hiding_merges(&HistoryScope::default(), &rev(&fixture, "other"))
            .unwrap(),
        None
    );
}

#[test]
fn refuses_anything_but_commit_ids() {
    let fixture = TestRepo::new();
    fixture.commit("A");
    let repo = Repo::open(fixture.path()).unwrap();

    assert!(repo.merge_sides(&["--all".into(), "HEAD".into()]).is_err());
    assert!(
        repo.hiding_merges(&HistoryScope::default(), "--all")
            .is_err()
    );
}

const DAY: i64 = 24 * 60 * 60;

/// `main` with a recent merged `feature`, and `old`: a tip off `main`
/// committed a year before the newest commit.
fn history_with_an_old_tip() -> TestRepo {
    let fixture = TestRepo::new();
    let now = 1_700_000_000;
    fixture.commit_at("base", now - 400 * DAY);
    fixture.git(&["checkout", "-q", "-b", "old"]);
    fixture.commit_at("old work", now - 365 * DAY);
    fixture.git(&["checkout", "-q", "main"]);
    fixture.git(&["checkout", "-q", "-b", "feature"]);
    fixture.commit_at("feature work", now - DAY);
    fixture.git(&["checkout", "-q", "main"]);
    fixture.commit_at("main work", now - DAY);
    fixture.git(&["merge", "-q", "--no-ff", "--no-edit", "feature"]);
    fixture
}

fn shas(commits: &[Commit]) -> Vec<String> {
    commits.iter().map(|c| c.sha.clone()).collect()
}

#[test]
fn a_quick_collapsed_page_uses_provisional_starts_until_the_exact_ones_are_kept() {
    let fixture = history_with_an_old_tip();
    let repo = Repo::open(fixture.path()).unwrap();
    let (scope, order) = (
        HistoryScope::of(fixture.every_ref()),
        HistoryOrder::FirstParent,
    );

    let (quick, provisional) = repo
        .history_page_without_files(&scope, order, 0, 500)
        .unwrap();

    assert!(provisional);
    assert!(!quick.iter().any(|c| c.subject == "old work"));
    let exact = repo.history_page(&scope, order, 0, 500).unwrap();
    assert!(exact.iter().any(|c| c.subject == "old work"));
    // The exact page kept its starts: the next quick page uses them.
    let (again, provisional) = repo
        .history_page_without_files(&scope, order, 0, 500)
        .unwrap();
    assert!(!provisional);
    assert_eq!(shas(&again), shas(&exact));
}

#[test]
fn provisional_starts_give_the_exact_rows_when_no_old_tip_stands_alone() {
    let fixture = history_with_an_old_tip();
    fixture.git(&["branch", "-D", "old"]);
    let repo = Repo::open(fixture.path()).unwrap();
    let (scope, order) = (
        HistoryScope::of(fixture.every_ref()),
        HistoryOrder::FirstParent,
    );

    let (quick, provisional) = repo
        .history_page_without_files(&scope, order, 0, 500)
        .unwrap();

    assert!(provisional);
    assert_eq!(
        shas(&quick),
        shas(&repo.history_page(&scope, order, 0, 500).unwrap())
    );
}

#[test]
fn a_quick_topological_page_stops_90_days_back_without_a_commit_graph() {
    let fixture = history_with_an_old_tip();
    let repo = Repo::open(fixture.path()).unwrap();
    let (scope, order) = (HistoryScope::of(fixture.every_ref()), HistoryOrder::Topo);

    let (quick, provisional) = repo
        .history_page_without_files(&scope, order, 0, 500)
        .unwrap();

    assert!(provisional);
    assert!(quick.iter().all(|c| c.subject != "base"));
    // With a commit-graph, the topological walk is cheap: the page is exact.
    repo.write_commit_graph().unwrap();
    let (quick, provisional) = repo
        .history_page_without_files(&scope, order, 0, 500)
        .unwrap();
    assert!(!provisional);
    assert_eq!(
        shas(&quick),
        shas(&repo.history_page(&scope, order, 0, 500).unwrap())
    );
}

#[test]
fn a_quick_page_ignores_the_users_show_signature_setting() {
    let fixture = history_with_an_old_tip();
    fixture.git(&["config", "log.showSignature", "true"]);
    let repo = Repo::open(fixture.path()).unwrap();
    for order in [HistoryOrder::FirstParent, HistoryOrder::Topo] {
        let (quick, _) = repo
            .history_page_without_files(&HistoryScope::of(fixture.every_ref()), order, 0, 500)
            .unwrap();
        assert!(
            quick.iter().any(|c| c.subject.starts_with("Merge")),
            "{order:?}"
        );
    }
}
