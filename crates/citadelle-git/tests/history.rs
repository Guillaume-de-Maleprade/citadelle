mod support;

use citadelle_git::{HistoryScope, RefChip, Repo};
use support::TestRepo;

fn subjects(repo: &Repo, skip: usize, limit: usize) -> Vec<String> {
    repo.history_page(&HistoryScope::Head, skip, limit)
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

    let page = repo.history_page(&HistoryScope::Head, 0, 500).unwrap();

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
        repo.history_page(&HistoryScope::Head, 0, 500)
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
