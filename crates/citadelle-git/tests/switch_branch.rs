mod support;

use citadelle_git::{HeadState, Repo};
use support::TestRepo;

#[test]
fn head_state_names_the_branch_or_the_detached_commit() {
    let repo = TestRepo::new();
    let opened = Repo::open(repo.path()).unwrap();
    assert_eq!(
        opened.head_state().unwrap(),
        HeadState::Branch {
            name: "main".to_owned()
        }
    );

    let sha = repo.commit_all("first");
    repo.git(&["switch", "-q", "--detach", "HEAD"]);

    assert_eq!(
        opened.head_state().unwrap(),
        HeadState::Detached {
            sha: sha[..7].to_owned()
        }
    );
}

#[test]
fn switching_checks_out_the_branch() {
    let repo = TestRepo::new();
    repo.commit("first");
    repo.git(&["branch", "feature/ünï-côde"]);
    let opened = Repo::open(repo.path()).unwrap();

    opened.switch_branch("feature/ünï-côde").unwrap();

    assert_eq!(opened.head().unwrap().as_deref(), Some("feature/ünï-côde"));
}

#[test]
fn a_refused_switch_fails_with_gits_message_and_stays_put() {
    let repo = TestRepo::new();
    repo.write("a.txt", "one\n");
    repo.commit_all("first");
    repo.git(&["switch", "-q", "-c", "other"]);
    repo.write("a.txt", "two\n");
    repo.commit_all("second");
    repo.git(&["switch", "-q", "main"]);
    repo.write("a.txt", "local\n");
    let opened = Repo::open(repo.path()).unwrap();

    let error = opened.switch_branch("other").unwrap_err();

    assert!(
        error
            .to_string()
            .contains("would be overwritten by checkout"),
        "{error}"
    );
    assert_eq!(opened.head().unwrap().as_deref(), Some("main"));
}

#[test]
fn a_branch_name_is_never_read_as_an_option() {
    let repo = TestRepo::new();
    repo.commit("first");
    let opened = Repo::open(repo.path()).unwrap();

    assert!(opened.switch_branch("--detach").is_err());
    assert_eq!(opened.head().unwrap().as_deref(), Some("main"));
}

#[test]
fn a_tag_with_the_same_name_does_not_change_the_branch_label_or_list() {
    let repo = TestRepo::new();
    repo.commit("first");
    repo.git(&["tag", "main"]);
    let opened = Repo::open(repo.path()).unwrap();

    assert_eq!(
        opened.head_state().unwrap(),
        HeadState::Branch {
            name: "main".to_owned()
        }
    );
    assert_eq!(opened.local_branches().unwrap(), vec!["main"]);
}

#[test]
fn switching_never_creates_a_local_branch_from_a_remote_only_name() {
    let repo = TestRepo::new();
    let sha = repo.commit_all("first");
    repo.git(&["config", "remote.origin.url", "."]);
    repo.git(&[
        "config",
        "remote.origin.fetch",
        "+refs/heads/*:refs/remotes/origin/*",
    ]);
    repo.git(&["update-ref", "refs/remotes/origin/remote-only", &sha]);
    let opened = Repo::open(repo.path()).unwrap();

    assert!(opened.switch_branch("remote-only").is_err());
    assert_eq!(opened.head().unwrap().as_deref(), Some("main"));
    assert_eq!(opened.local_branches().unwrap(), vec!["main"]);
}
