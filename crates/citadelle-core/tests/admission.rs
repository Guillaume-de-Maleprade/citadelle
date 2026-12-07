//! Run admission: whether an action may start a run now, and why not, for the
//! window, the agent (MCP) and an action editor draft.

use citadelle_core::{
    Admitted, Caller, Candidate, ConfigSet, ConfigStore, Place, Refusal, Target, Trust, Writer,
    action_fingerprint, admit,
};

const USER: &str = r#"
[settings]
ai_actions = false

[[action]]
id = "push"
label = "Push"
command = "git push"
places = ["toolbar"]

[[action]]
id = "keyed"
label = "Keyed"
command = "echo keyed"
shortcut = "ctrl+shift+k"

[[action]]
id = "off"
label = "Off"
command = "echo off"
places = ["toolbar"]
shortcut = "ctrl+shift+o"
enabled = false

[[action]]
id = "draft"
label = "Draft"
command = "agent draft"
places = ["toolbar"]
ai = true

[[action]]
id = "wipe"
label = "Wipe"
command = "echo wipe"
places = ["toolbar"]
confirm = true
"#;

const REPO: &str = "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make deploy\"\nplaces = [\"toolbar\"]\n";

fn set(repo_trust: Trust) -> ConfigSet {
    let mut set = ConfigSet::with_builtins(Vec::new());
    set.load_user("config.toml", Some(USER)).unwrap();
    set.load_repo(".citadelle.toml", Some(REPO), repo_trust)
        .unwrap();
    set
}

const TOOLBAR: Caller = Caller::Window {
    place: Some(Place::Toolbar),
};
const SHORTCUT: Caller = Caller::Window { place: None };

/// What `caller` gets for a confirmed run of `id` as the window last showed it.
fn confirmed(set: &ConfigSet, caller: Caller, id: &str) -> Result<Admitted, Refusal> {
    let fingerprint = set
        .actions()
        .into_iter()
        .find(|action| action.id == id)
        .map(|action| action_fingerprint(&action, &[]));
    admit(
        set,
        &[],
        Candidate::Saved {
            id,
            caller,
            expected_fingerprint: fingerprint.as_deref(),
        },
        true,
    )
}

#[test]
fn each_caller_is_refused_for_the_first_reason_that_applies() {
    let untrusted = set(Trust::Untrusted);
    let trusted = set(Trust::Trusted);
    let cases = [
        (&trusted, TOOLBAR, "nope", Err(Refusal::Unknown)),
        (&trusted, Caller::Agent, "nope", Err(Refusal::Unknown)),
        // The window only runs an action from a place it shows in, or by its shortcut.
        (&trusted, TOOLBAR, "keyed", Err(Refusal::Unknown)),
        (&trusted, SHORTCUT, "push", Err(Refusal::Unknown)),
        (&trusted, SHORTCUT, "keyed", Ok(())),
        (&trusted, Caller::Agent, "keyed", Ok(())),
        (&untrusted, TOOLBAR, "deploy", Err(Refusal::NotTrusted)),
        (
            &untrusted,
            Caller::Agent,
            "deploy",
            Err(Refusal::NotTrusted),
        ),
        (&trusted, TOOLBAR, "deploy", Ok(())),
        (&trusted, TOOLBAR, "off", Err(Refusal::Disabled)),
        (&trusted, Caller::Agent, "off", Err(Refusal::Disabled)),
        (&trusted, TOOLBAR, "draft", Err(Refusal::AiOff)),
        (&trusted, Caller::Agent, "draft", Err(Refusal::AiOff)),
        (&trusted, TOOLBAR, "push", Ok(())),
        (&trusted, Caller::Agent, "push", Ok(())),
    ];
    for (set, caller, id, expected) in cases {
        let got = confirmed(set, caller, id).map(|admitted| assert_eq!(admitted.action.id, id));
        assert_eq!(got, expected, "{caller:?} runs {id}");
    }
}

#[test]
fn find_refuses_like_admit_but_asks_no_confirmation() {
    let set = set(Trust::Trusted);

    assert_eq!(set.find(TOOLBAR, "wipe").unwrap().id, "wipe");
    assert_eq!(set.find(TOOLBAR, "off").unwrap_err(), Refusal::Disabled);
    assert_eq!(set.find(TOOLBAR, "keyed").unwrap_err(), Refusal::Unknown);
}

#[test]
fn a_confirm_action_needs_the_confirmation_from_every_caller() {
    let set = set(Trust::Trusted);
    let wipe = set.find(TOOLBAR, "wipe").unwrap();
    let fingerprint = action_fingerprint(&wipe, &[]);
    for caller in [TOOLBAR, Caller::Agent] {
        let candidate = || Candidate::Saved {
            id: "wipe",
            caller,
            expected_fingerprint: Some(&fingerprint),
        };
        assert_eq!(
            admit(&set, &[], candidate(), false).unwrap_err(),
            Refusal::NeedsConfirm
        );
        assert!(admit(&set, &[], candidate(), true).is_ok());
    }
}

#[test]
fn the_window_is_refused_an_action_that_changed_since_it_showed_it() {
    let set = set(Trust::Trusted);
    let saved = |expected_fingerprint| Candidate::Saved {
        id: "push",
        caller: TOOLBAR,
        expected_fingerprint,
    };

    assert_eq!(
        admit(&set, &[], saved(Some("stale")), true).unwrap_err(),
        Refusal::Changed
    );
    assert_eq!(
        admit(&set, &[], saved(None), true).unwrap_err(),
        Refusal::Changed
    );
    // A changed action is reported before the confirmation it would also need.
    let wipe = Candidate::Saved {
        id: "wipe",
        caller: TOOLBAR,
        expected_fingerprint: Some("stale"),
    };
    assert_eq!(admit(&set, &[], wipe, false).unwrap_err(), Refusal::Changed);
}

#[test]
fn an_unreviewed_action_needs_the_window_to_confirm_and_its_run_reviews_the_changes() {
    let folder = tempfile::tempdir().unwrap();
    let store = ConfigStore::new(folder.path());
    store.add(&Target::User, Writer::Mcp, REPO).unwrap();
    let mut set = ConfigSet::with_builtins(Vec::new());
    let text = std::fs::read_to_string(store.user_file()).unwrap();
    set.load_user("config.toml", Some(&text)).unwrap();
    let unreviewed = store.unreviewed_changes(None);
    assert_eq!(unreviewed.len(), 1);
    let deploy = set.find(TOOLBAR, "deploy").unwrap();
    let fingerprint = action_fingerprint(&deploy, &unreviewed);
    assert_ne!(fingerprint, action_fingerprint(&deploy, &[]));
    let window = || Candidate::Saved {
        id: "deploy",
        caller: TOOLBAR,
        expected_fingerprint: Some(&fingerprint),
    };

    assert_eq!(
        admit(&set, &unreviewed, window(), false).unwrap_err(),
        Refusal::NeedsConfirm
    );
    let admitted = admit(&set, &unreviewed, window(), true).unwrap();
    assert_eq!(admitted.reviews, unreviewed);

    // The agent runs what it wrote: no confirmation, and its run reviews nothing.
    let agent = Candidate::Saved {
        id: "deploy",
        caller: Caller::Agent,
        expected_fingerprint: None,
    };
    let admitted = admit(&set, &unreviewed, agent, false).unwrap();
    assert!(admitted.reviews.is_empty());
}

#[test]
fn a_draft_is_checked_for_its_confirmation_only() {
    let set = set(Trust::Trusted);
    let disabled = set
        .actions()
        .into_iter()
        .find(|action| action.id == "off")
        .unwrap();
    let mut confirm = disabled.clone();
    confirm.confirm = Some(citadelle_core::Confirm::Yes);

    let admitted = admit(&set, &[], Candidate::Draft(Box::new(disabled)), false).unwrap();
    assert_eq!(admitted.action.id, "off");
    assert_eq!(
        admit(
            &set,
            &[],
            Candidate::Draft(Box::new(confirm.clone())),
            false
        )
        .unwrap_err(),
        Refusal::NeedsConfirm
    );
    assert!(admit(&set, &[], Candidate::Draft(Box::new(confirm)), true).is_ok());
}

#[test]
fn a_disabled_action_shows_in_no_place_and_holds_no_shortcut() {
    let set = set(Trust::Untrusted);
    let shown: Vec<_> = set
        .actions_in(Place::Toolbar)
        .into_iter()
        .map(|action| action.id)
        .collect();

    // An untrusted action still shows, greyed out; disabled and AI ones do not.
    assert_eq!(shown, ["push", "wipe", "deploy"]);
    let keyed: Vec<_> = set
        .shortcut_actions()
        .into_iter()
        .map(|action| action.id)
        .collect();
    assert_eq!(keyed, ["keyed"]);
}
