use super::*;
use citadelle_core::{ConfigSet, Place, Trust};

#[test]
fn read_only_detail_previews_even_an_off_untrusted_action_without_a_place() {
    let mut set = ConfigSet::new();
    set.load_repo("repo.toml", Some("[[action]]\nid = 'a'\nlabel = 'A'\ncommand = 'echo ${file}'\nenabled = false\nai = true\n"), Trust::Untrusted).unwrap();
    let action = set.actions().into_iter().find(|a| a.id == "a").unwrap();
    let repo = Repo {
        root: "C:/repo".into(),
        git_dir: "C:/repo/.git".into(),
        common_dir: "C:/repo/.git".into(),
        markers: Default::default(),
        starts: Default::default(),
    };
    let detail = inspect(
        action,
        Some(&repo),
        &Selection::Files {
            files: vec!["a b.txt".into()],
            sha: None,
        },
    );
    assert_eq!(detail.resolved.as_deref(), Some("echo 'a b.txt'"));
    assert!(detail.action.untrusted);
    assert!(!detail.action.enabled);
}

#[test]
fn untrusted_and_ignored_repo_actions_are_visible_but_never_resolved_for_a_run() {
    let mut set = ConfigSet::new();
    let content = "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"echo deploy\"\nplaces = [\"toolbar\", \"file\", \"commit-box\"]\n";
    for trust in [Trust::Untrusted, Trust::Ignored] {
        set.load_repo(".citadelle.toml", Some(content), trust)
            .unwrap();
        for place in [Place::Toolbar, Place::File, Place::CommitBox] {
            let actions = placed(set.actions_in(place), None, &Selection::Nothing);
            let action = actions.iter().find(|a| a.action.id == "deploy").unwrap();
            assert!(action.action.untrusted);
            assert_eq!(
                action.greyed.as_deref(),
                Some("Not trusted, review repo file")
            );
            assert_eq!(action.resolved, None);
        }
    }
}

#[test]
fn placed_actions_carry_the_unreviewed_mark_of_their_id() {
    let mut set = ConfigSet::new();
    set.load_user("config.toml", Some("[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"echo deploy\"\nplaces = [\"toolbar\"]\n"))
        .unwrap();
    let mut actions = placed(set.actions_in(Place::Toolbar), None, &Selection::Nothing);
    assert!(actions.iter().all(|a| !a.unreviewed));

    mark_unreviewed(&mut actions, &["deploy".to_owned()].into());

    let marked: Vec<&str> = actions
        .iter()
        .filter(|a| a.unreviewed)
        .map(|a| a.action.id.as_str())
        .collect();
    assert_eq!(marked, ["deploy"]);
}
