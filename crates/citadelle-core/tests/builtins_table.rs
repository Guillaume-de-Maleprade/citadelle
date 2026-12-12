//! Each built-in's label, command, places and icon match the spec §7 table.

use citadelle_core::{Action, Place, builtins};

fn builtin(id: &str) -> Action {
    builtins()
        .into_iter()
        .find(|action| action.id == id)
        .unwrap_or_else(|| panic!("no built-in {id}"))
}

#[test]
fn labels_commands_and_places_match_the_spec_table() {
    use Place::*;
    let table: [(&str, &str, &str, &[Place]); 27] = [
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
            "open-folder",
            "Open in Explorer",
            "cmd /c start \"\" .",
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
            "switch-pull",
            "Switch and pull",
            "git switch ${branch} && git pull --ff-only",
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
            "cmd /c start \"\" ${file}",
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
fn every_built_in_has_its_icon_from_the_spec_table() {
    let table: [(&str, &str); 28] = [
        ("fetch", "refresh-cw"),
        ("pull", "arrow-down-to-line"),
        ("push", "arrow-up-from-line"),
        ("force-push", "arrow-up-from-line"),
        ("stash", "archive"),
        ("stash-pop", "archive-restore"),
        ("discard-all", "eraser"),
        ("amend", "pencil"),
        ("open-terminal", "square-terminal"),
        ("open-folder", "folder-open"),
        ("new-branch", "git-branch"),
        ("switch-branch", "git-commit-vertical"),
        ("switch-pull", "cloud-sync"),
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
