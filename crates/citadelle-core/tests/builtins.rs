//! The shipped built-in layer (spec §7) and how the user file changes it
//! (spec §5.3).

use citadelle_core::{
    Action, ActionLayout, ConfigSet, Confirm, InputKind, Layer, Output, Place, builtins,
};

const USER: &str = "C:/Users/me/AppData/Roaming/Citadelle/config.toml";

fn builtin(id: &str) -> Action {
    builtins()
        .into_iter()
        .find(|action| action.id == id)
        .unwrap_or_else(|| panic!("no built-in {id}"))
}

#[test]
fn the_28_built_ins_ship_in_order_with_draft_last() {
    let ids: Vec<String> = builtins().into_iter().map(|a| a.id).collect();
    assert_eq!(
        ids,
        [
            "builtin.fetch",
            "builtin.pull",
            "builtin.push",
            "builtin.force-push",
            "builtin.stash",
            "builtin.stash-pop",
            "builtin.discard-all",
            "builtin.amend",
            "builtin.open-terminal",
            "builtin.open-folder",
            "builtin.new-branch",
            "builtin.switch-branch",
            "builtin.switch-pull",
            "builtin.merge-branch",
            "builtin.rebase-onto-branch",
            "builtin.rename-branch",
            "builtin.delete-branch",
            "builtin.force-delete-branch",
            "builtin.branch-here",
            "builtin.checkout-commit",
            "builtin.cherry-pick",
            "builtin.revert",
            "builtin.reset-to",
            "builtin.tag-here",
            "builtin.copy-sha",
            "builtin.copy-path",
            "builtin.open-file",
            "builtin.draft-message",
        ]
    );
}

#[test]
fn every_built_in_is_built_in_enabled_described_in_the_palette_without_a_shortcut() {
    for action in builtins() {
        assert_eq!(action.layer, Layer::BuiltIn, "{}", action.id);
        assert!(action.enabled, "{}", action.id);
        assert!(action.places.contains(&Place::Palette), "{}", action.id);
        assert!(action.shortcut.is_none(), "{}", action.id);
        assert!(
            action.description.as_deref().is_some_and(|d| !d.is_empty()),
            "{}",
            action.id
        );
        assert_eq!(
            action.ai,
            action.id == "builtin.draft-message",
            "{}",
            action.id
        );
    }
}

#[test]
fn draft_writes_the_message_from_the_staged_diff_with_claude() {
    let draft = builtin("builtin.draft-message");
    assert_eq!(draft.label, "Draft");
    assert_eq!(
        draft.description.as_deref(),
        Some("Write a commit message from the staged changes")
    );
    assert_eq!(draft.icon.as_deref(), Some("sparkles"));
    assert_eq!(draft.places, [Place::CommitBox, Place::Palette]);
    assert_eq!(draft.output, Output::Message);
    assert_eq!(draft.timeout, Some(15));
    assert!(draft.ai);
    assert!(draft.confirm.is_none());
    assert!(draft.inputs.is_empty());
    assert_eq!(
        draft.command,
        concat!(
            "git diff --cached | claude -p \"Write a git commit message for this staged diff. ",
            "First line: a summary under 72 characters. Then, only if needed, a blank line and a ",
            "short body. Output only the message.\""
        )
    );
}

#[test]
fn draft_is_hidden_until_ai_actions_are_on() {
    let mut set = ConfigSet::new();
    set.load_user(USER, None).unwrap();
    assert!(
        !set.actions_in(Place::CommitBox)
            .iter()
            .any(|a| a.id == "builtin.draft-message"),
        "AI actions are off by default"
    );
    set.load_user(
        USER,
        Some(
            "[settings]
ai_actions = true
",
        ),
    )
    .unwrap();
    assert!(
        set.actions_in(Place::CommitBox)
            .iter()
            .any(|a| a.id == "builtin.draft-message")
    );
}

#[test]
fn another_agent_is_an_override_of_draft() {
    let mut set = ConfigSet::new();
    set.load_user(
        USER,
        Some(
            "[[action]]
id = \"builtin.draft-message\"
command = \"git diff --cached | my-agent\"
",
        ),
    )
    .unwrap();
    let draft = set
        .actions()
        .into_iter()
        .find(|a| a.id == "builtin.draft-message")
        .unwrap();
    assert_eq!(draft.command, "git diff --cached | my-agent");
    assert_eq!(draft.output, Output::Message);
    assert!(draft.ai);
}

#[test]
fn only_work_losing_or_remote_rewriting_built_ins_confirm() {
    let confirming: Vec<String> = builtins()
        .into_iter()
        .filter(|a| a.confirm.is_some())
        .map(|a| a.id)
        .collect();
    assert_eq!(
        confirming,
        [
            "builtin.force-push",
            "builtin.discard-all",
            "builtin.force-delete-branch",
            "builtin.reset-to",
        ]
    );
    assert_eq!(builtin("builtin.force-push").confirm, Some(Confirm::Yes));
}

#[test]
fn only_cherry_pick_takes_several_commits() {
    let multi: Vec<String> = builtins()
        .into_iter()
        .filter(|a| a.multi)
        .map(|a| a.id)
        .collect();
    assert_eq!(multi, ["builtin.cherry-pick"]);
}

/// A normal run stops what its command started (spec §9), so an app that
/// `start` launches would close at once. Explorer keeps its window because
/// the shell owns it, so `open-folder` stays a normal run.
#[test]
fn only_open_file_is_detached() {
    let detached: Vec<String> = builtins()
        .into_iter()
        .filter(|a| a.detach)
        .map(|a| a.id)
        .collect();
    assert_eq!(detached, ["builtin.open-file"]);
}

#[test]
fn name_inputs_are_text_and_reset_mode_is_a_choice_defaulting_to_mixed() {
    for id in ["new-branch", "rename-branch", "branch-here", "tag-here"] {
        let action = builtin(&format!("builtin.{id}"));
        assert_eq!(action.inputs.len(), 1, "{id}");
        assert_eq!(action.inputs[0].name, "name", "{id}");
        assert_eq!(
            action.inputs[0].kind,
            InputKind::Text { default: None },
            "{id}"
        );
    }
    let reset = builtin("builtin.reset-to");
    assert_eq!(reset.inputs.len(), 1);
    assert_eq!(reset.inputs[0].name, "mode");
    assert_eq!(
        reset.inputs[0].kind,
        InputKind::Choice {
            options: vec!["soft".into(), "mixed".into(), "hard".into()],
            default: Some("mixed".into()),
        }
    );
    let with_inputs: Vec<String> = builtins()
        .into_iter()
        .filter(|a| !a.inputs.is_empty())
        .map(|a| a.id)
        .collect();
    assert_eq!(with_inputs.len(), 5);
}

#[test]
fn the_user_file_overrides_a_built_in_field_by_field() {
    let mut set = ConfigSet::new();
    set.load_user(
        USER,
        Some("[[action]]\nid = \"builtin.push\"\ncommand = \"git push\"\nplaces = [\"palette\"]\n"),
    )
    .unwrap();

    let push = set
        .actions()
        .into_iter()
        .find(|a| a.id == "builtin.push")
        .unwrap();
    assert_eq!(push.command, "git push");
    assert_eq!(push.places, [Place::Palette]);
    assert_eq!(push.label, "Push");
    assert_eq!(push.overridden_by, [Layer::User]);
    assert!(
        !set.actions_in(Place::Toolbar)
            .iter()
            .any(|a| a.id == "builtin.push")
    );
    assert_eq!(set.actions()[2].id, "builtin.push", "keeps its position");
}

#[test]
fn the_user_file_can_switch_off_every_built_in() {
    let text: String = builtins()
        .iter()
        .map(|a| format!("[[action]]\nid = \"{}\"\nenabled = false\n\n", a.id))
        .collect();
    let mut set = ConfigSet::new();
    set.load_user(USER, Some(&text)).unwrap();

    assert_eq!(set.actions().len(), 28, "disabled actions stay listed");
    assert!(set.actions().iter().all(|a| !a.enabled));
    for place in [
        Place::Toolbar,
        Place::Palette,
        Place::Commit,
        Place::Working,
        Place::File,
        Place::Branch,
        Place::CommitBox,
    ] {
        assert!(set.actions_in(place).is_empty(), "{place:?}");
    }
}

/// The toolbar draws its first frame before the full Lucide set loads, so
/// every built-in's icon is one of the client's window icons, which ship in
/// the startup bundle (spec §13.4).
#[test]
fn every_built_in_icon_is_a_window_icon() {
    let window_icons = include_str!("../../../app/src/app/icon/window-icons.ts");
    for action in builtins() {
        let Some(icon) = action.icon else { continue };
        assert!(
            window_icons.contains(&format!("\n  {icon}:"))
                || window_icons.contains(&format!("\n  '{icon}':")),
            "{}: {icon} is not in window-icons.ts",
            action.id
        );
    }
}

#[test]
fn draft_hides_its_label_and_the_others_show_icon_then_label() {
    for action in builtins() {
        let expected = if action.id == "builtin.draft-message" {
            ActionLayout::IconOnly
        } else {
            ActionLayout::IconLeft
        };
        assert_eq!(action.layout, expected, "{}", action.id);
    }
}

#[test]
fn an_override_sets_a_built_ins_layout() {
    let mut set = ConfigSet::new();
    set.load_user(
        USER,
        Some("[[action]]\nid = \"builtin.fetch\"\nlayout = \"icon-right\"\n"),
    )
    .unwrap();
    let fetch = set
        .actions()
        .into_iter()
        .find(|a| a.id == "builtin.fetch")
        .unwrap();
    assert_eq!(fetch.layout, ActionLayout::IconRight);
    assert_eq!(fetch.field_sources["layout"], Layer::User);
}
