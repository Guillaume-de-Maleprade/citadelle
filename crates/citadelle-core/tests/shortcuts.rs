use citadelle_core::{ConfigSet, KeyStroke, Trust, shortcut_matches};

#[test]
fn digits_use_physical_keys_but_letters_and_punctuation_use_typed_characters() {
    let key = KeyStroke {
        key: "&",
        code: "Digit1",
        ctrl: true,
        alt: false,
        shift: false,
        meta: false,
    };
    assert!(shortcut_matches("ctrl+1", &key));
    assert!(!shortcut_matches("ctrl+shift+1", &key));
    assert!(shortcut_matches(
        "ctrl+a",
        &KeyStroke {
            key: "a",
            code: "KeyQ",
            ..key
        }
    ));
    assert!(!shortcut_matches(
        "ctrl+q",
        &KeyStroke {
            key: "a",
            code: "KeyQ",
            ..key
        }
    ));
    assert!(shortcut_matches(
        "ctrl+,",
        &KeyStroke {
            key: ",",
            code: "KeyM",
            ..key
        }
    ));
    assert!(!shortcut_matches(
        "ctrl+1",
        &KeyStroke { meta: true, ..key }
    ));
}

#[test]
fn plus_is_a_punctuation_key_and_named_keys_match_browser_events() {
    let key = KeyStroke {
        key: "+",
        code: "Equal",
        ctrl: true,
        alt: false,
        shift: false,
        meta: false,
    };
    let mut set = ConfigSet::with_builtins(vec![]);
    set.load_user(
        "user",
        Some(
            "[[action]]\nid = \"plus\"\nlabel = \"Plus\"\ncommand = \"x\"\nshortcut = \"ctrl++\"\n",
        ),
    )
    .unwrap();
    assert!(set.warnings().is_empty());
    assert!(shortcut_matches("ctrl++", &key));
    assert!(shortcut_matches(
        "ctrl+up",
        &KeyStroke {
            key: "ArrowUp",
            ..key
        }
    ));
    assert!(shortcut_matches(
        "ctrl+space",
        &KeyStroke { key: " ", ..key }
    ));
    assert!(!shortcut_matches("ctrl+", &key));
}

#[test]
fn reserved_keys_win_and_clashes_name_the_holder_without_rejecting_the_file() {
    let mut set = ConfigSet::with_builtins(vec![]);
    set.load_user(
        "user",
        Some(
            r#"
[[action]]
id = "palette"
label = "Steal palette"
command = "x"
shortcut = "ctrl+p"
[[action]]
id = "first"
label = "First"
command = "x"
shortcut = "alt+shift+x"
[[action]]
id = "second"
label = "Second"
command = "x"
shortcut = "shift+alt+x"
"#,
        ),
    )
    .unwrap();
    let actions = set.actions();
    assert_eq!(actions[0].shortcut, None);
    assert!(
        actions[0]
            .shortcut_warning
            .as_deref()
            .unwrap()
            .contains("Command palette")
    );
    assert_eq!(actions[1].shortcut.as_deref(), Some("alt+shift+x"));
    assert_eq!(actions[2].shortcut, None);
    assert!(
        actions[2]
            .shortcut_warning
            .as_deref()
            .unwrap()
            .contains("First")
    );
    assert_eq!(set.warnings().len(), 2);
}

#[test]
fn repo_shortcut_overrides_win_in_file_order_even_for_inherited_actions() {
    let mut set = ConfigSet::new();
    set.load_user(
        "user",
        Some(
            r#"
[[action]]
id = "mine"
label = "Mine"
command = "x"
shortcut = "ctrl+u"
[[action]]
id = "builtin.push"
shortcut = "ctrl+y"
"#,
        ),
    )
    .unwrap();
    set.load_repo(
        "repo",
        Some(
            r#"
[[action]]
id = "mine"
shortcut = "ctrl+y"
[[action]]
id = "builtin.fetch"
shortcut = "ctrl+y"
[[action]]
id = "builtin.push"
label = "Repo push label only"
"#,
        ),
        Trust::Trusted,
    )
    .unwrap();
    let actions = set.actions();
    let find = |id| actions.iter().find(|action| action.id == id).unwrap();
    assert_eq!(find("mine").shortcut.as_deref(), Some("ctrl+y"));
    assert_eq!(find("builtin.fetch").shortcut, None);
    assert_eq!(find("builtin.push").shortcut, None);
    assert!(
        find("builtin.push")
            .shortcut_warning
            .as_deref()
            .unwrap()
            .contains("Mine")
    );
}

#[test]
fn malformed_override_drops_inherited_shortcut_and_exposes_its_warning_on_the_action() {
    let mut set = ConfigSet::new();
    set.load_user(
        "user",
        Some("[[action]]\nid = \"builtin.push\"\nshortcut = \"ctrl+u\"\n"),
    )
    .unwrap();
    set.load_repo(
        "repo",
        Some("[[action]]\nid = \"builtin.push\"\nshortcut = \"shift+u\"\n"),
        Trust::Trusted,
    )
    .unwrap();
    let action = set
        .actions()
        .into_iter()
        .find(|a| a.id == "builtin.push")
        .unwrap();
    assert_eq!(action.shortcut, None);
    assert!(
        action
            .shortcut_warning
            .unwrap()
            .contains("needs Ctrl or Alt")
    );
}

#[test]
fn an_untrusted_file_neither_claims_keys_nor_promotes_overrides() {
    let mut set = ConfigSet::new();
    set.load_user(
        "user",
        Some(
            r#"
[[action]]
id = "mine"
label = "Mine"
command = "x"
shortcut = "ctrl+u"
[[action]]
id = "builtin.push"
shortcut = "ctrl+u"
"#,
        ),
    )
    .unwrap();
    set.load_repo(
        "repo",
        Some(
            r#"
[[action]]
id = "untrusted"
label = "Untrusted"
command = "x"
shortcut = "ctrl+u"
[[action]]
id = "builtin.push"
shortcut = "ctrl+u"
"#,
        ),
        Trust::Untrusted,
    )
    .unwrap();
    let actions = set.actions();
    assert_eq!(
        actions
            .iter()
            .find(|a| a.id == "mine")
            .unwrap()
            .shortcut
            .as_deref(),
        Some("ctrl+u")
    );
    assert_eq!(
        actions
            .iter()
            .find(|a| a.id == "builtin.push")
            .unwrap()
            .shortcut,
        None
    );
    set.set_repo_trust(Trust::Trusted);
    assert_eq!(
        set.actions()
            .iter()
            .find(|a| a.id == "mine")
            .unwrap()
            .shortcut,
        None
    );
}
