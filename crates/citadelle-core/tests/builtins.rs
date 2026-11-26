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
fn the_26_built_ins_ship_in_order_with_draft_last() {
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
            "builtin.new-branch",
            "builtin.switch-branch",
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
fn labels_commands_and_places_match_the_spec_table() {
    use Place::*;
    let table: [(&str, &str, &str, &[Place]); 25] = [
        (
            "fetch",
            "Fetch",
            "git fetch --all --prune",
            &[Toolbar, Palette],
        ),
        ("pull", "Pull", "git pull --ff-only", &[Toolbar, Palette]),
        (
            "push",
            "Push",
            "git push -u origin ${head}",
            &[Toolbar, Palette],
        ),
        (
            "force-push",
            "Force push",
            "git push --force-with-lease",
            &[Palette],
        ),
        (
            "stash",
            "Stash",
            "git stash push -u",
            &[Toolbar, Working, Palette],
        ),
        (
            "stash-pop",
            "Pop stash",
            "git stash pop",
            &[Toolbar, Palette],
        ),
        (
            "discard-all",
            "Discard all changes",
            "git reset --hard && git clean -fd",
            &[Working, Palette],
        ),
        (
            "amend",
            "Amend last commit (keep message)",
            "git commit --amend --no-edit",
            &[Working, Palette],
        ),
        (
            "open-terminal",
            "Open terminal here",
            "wt -d .",
            &[Toolbar, Palette],
        ),
        (
            "new-branch",
            "New branch",
            "git switch -c ${name}",
            &[Palette],
        ),
        (
            "switch-branch",
            "Switch to branch",
            "git switch ${branch}",
            &[Branch, Palette],
        ),
        (
            "merge-branch",
            "Merge into current",
            "git merge ${branch}",
            &[Branch, Palette],
        ),
        (
            "rebase-onto-branch",
            "Rebase current onto",
            "git rebase ${branch}",
            &[Branch, Palette],
        ),
        (
            "rename-branch",
            "Rename",
            "git branch -m ${branch} ${name}",
            &[Branch, Palette],
        ),
        (
            "delete-branch",
            "Delete",
            "git branch -d ${branch}",
            &[Branch, Palette],
        ),
        (
            "force-delete-branch",
            "Delete (unmerged)",
            "git branch -D ${branch}",
            &[Branch, Palette],
        ),
        (
            "branch-here",
            "New branch here",
            "git switch -c ${name} ${sha}",
            &[Commit, Palette],
        ),
        (
            "checkout-commit",
            "Check out (detached)",
            "git switch --detach ${sha}",
            &[Commit, Palette],
        ),
        (
            "cherry-pick",
            "Cherry-pick",
            "git cherry-pick ${shas}",
            &[Commit, Palette],
        ),
        (
            "revert",
            "Revert",
            "git revert --no-edit ${sha}",
            &[Commit, Palette],
        ),
        (
            "reset-to",
            "Reset current branch here",
            "git reset --${mode} ${sha}",
            &[Commit, Palette],
        ),
        (
            "tag-here",
            "Tag",
            "git tag ${name} ${sha}",
            &[Commit, Palette],
        ),
        (
            "copy-sha",
            "Copy SHA",
            "printf %s ${sha} | clip",
            &[Commit, Palette],
        ),
        (
            "copy-path",
            "Copy path",
            "printf %s ${file} | clip",
            &[File, Palette],
        ),
        (
            "open-file",
            "Open file",
            "cmd //c start \"\" ${file}",
            &[File, Palette],
        ),
    ];
    for (id, label, command, places) in table {
        let action = builtin(&format!("builtin.{id}"));
        assert_eq!(action.label, label, "{id}");
        assert_eq!(action.command, command, "{id}");
        assert_eq!(action.places, places, "{id}");
    }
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

    assert_eq!(set.actions().len(), 26, "disabled actions stay listed");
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

#[test]
fn every_built_in_has_its_icon_from_the_spec_table() {
    let table: [(&str, &str); 26] = [
        ("fetch", "refresh-cw"),
        ("pull", "arrow-down-to-line"),
        ("push", "arrow-up-from-line"),
        ("force-push", "arrow-up-from-line"),
        ("stash", "archive"),
        ("stash-pop", "archive-restore"),
        ("discard-all", "eraser"),
        ("amend", "pencil"),
        ("open-terminal", "square-terminal"),
        ("new-branch", "git-branch"),
        ("switch-branch", "git-commit-vertical"),
        ("merge-branch", "git-merge"),
        ("rebase-onto-branch", "git-pull-request-arrow"),
        ("rename-branch", "pencil"),
        ("delete-branch", "trash-2"),
        ("force-delete-branch", "trash-2"),
        ("branch-here", "git-branch"),
        ("checkout-commit", "git-commit-vertical"),
        ("cherry-pick", "cherry"),
        ("revert", "undo-2"),
        ("reset-to", "step-back"),
        ("tag-here", "tag"),
        ("copy-sha", "copy"),
        ("copy-path", "copy"),
        ("open-file", "external-link"),
        ("draft-message", "sparkles"),
    ];
    for (id, icon) in table {
        let action = builtin(&format!("builtin.{id}"));
        assert_eq!(action.icon.as_deref(), Some(icon), "{id}");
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
