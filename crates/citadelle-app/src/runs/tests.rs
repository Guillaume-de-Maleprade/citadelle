use super::*;
use citadelle_core::{ConfigSet, Place, Trust};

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
