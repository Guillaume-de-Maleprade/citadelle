//! The action editor's fields (spec §33): what it saves, what it checks, its
//! preview, and the history it shows, on real files in a temp folder.

use std::fs;

use citadelle_core::{
    ActionLayout, ConfigStore, EditorConfirm, EditorFields, EditorInput, EditorInputType, Output,
    Place, Target, Writer,
};
use tempfile::TempDir;

fn store() -> (TempDir, ConfigStore) {
    let folder = tempfile::tempdir().unwrap();
    let store = ConfigStore::new(folder.path());
    (folder, store)
}

/// Editor fields for a new action with only an id, a label and a command.
fn new_fields(id: &str, label: &str, command: &str) -> EditorFields {
    EditorFields {
        id: id.to_owned(),
        label: label.to_owned(),
        description: String::new(),
        command: command.to_owned(),
        places: Vec::new(),
        multi: false,
        inputs: Vec::new(),
        confirm: EditorConfirm::No,
        icon: String::new(),
        layout: ActionLayout::IconLeft,
        shortcut: String::new(),
        enabled: true,
        output: Output::Log,
        timeout: None,
        ai: false,
        detach: false,
    }
}

#[test]
fn a_save_reviews_only_the_config_changes_captured_when_the_editor_opened() {
    use citadelle_core::{FieldChange, RepoFile};

    let (folder, store) = store();
    let repo_path = folder.path().join(".citadelle.toml");
    let repo = Target::Repo(RepoFile {
        path: repo_path.clone(),
        trust_key: "repo".into(),
    });
    let original = store
        .add(
            &repo,
            Writer::Mcp,
            "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make deploy\"\n",
        )
        .unwrap()
        .change
        .unwrap();
    let updated = store
        .update(
            &repo,
            Writer::Mcp,
            "deploy",
            &[FieldChange::Set {
                field: "command".into(),
                value: "\"make ship\"".into(),
            }],
        )
        .unwrap()
        .change
        .unwrap();
    // The fields match the file, so Save writes nothing: only its reviews
    // can clear the mark, and fields populated before the agent's newer
    // change never reviews it.
    let unchanged = new_fields("deploy", "Deploy", "make ship");

    let written = store
        .save_editor_fields_with_reviews(&repo, &unchanged, false, Some(&repo_path), &[original.id])
        .unwrap();
    assert!(written.change.is_none());
    assert_eq!(
        store.unreviewed_changes(Some(&repo_path)),
        std::slice::from_ref(&updated)
    );

    store
        .save_editor_fields_with_reviews(
            &repo,
            &unchanged,
            false,
            Some(&repo_path),
            std::slice::from_ref(&updated.id),
        )
        .unwrap();
    assert!(store.unreviewed_changes(Some(&repo_path)).is_empty());
    assert_eq!(
        store.changes(Some("deploy"))[0].reviews.as_deref(),
        Some(updated.id.as_str())
    );
}

#[test]
fn saving_a_new_action_writes_only_the_fields_it_sets_and_records_an_editor_change() {
    let (folder, store) = store();
    let mut new = new_fields("deploy", "Deploy", "make deploy ${head}");
    new.places = vec![Place::Toolbar, Place::Palette];
    new.confirm = EditorConfirm::Message {
        message: "Ship it?".to_owned(),
    };

    let written = store.save_editor_fields(&Target::User, &new, true).unwrap();

    assert_eq!(
        fs::read_to_string(folder.path().join("config.toml")).unwrap(),
        "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make deploy ${head}\"\n\
         places = [\"toolbar\", \"palette\"]\nconfirm = \"Ship it?\"\n"
    );
    let change = written.change.expect("a recorded change");
    assert_eq!(change.writer, Writer::Editor);
    assert_eq!(change.before, "");
}

/// The fields the editor opens on for an effective action.
fn fields_of(action: &citadelle_core::Action) -> EditorFields {
    EditorFields {
        id: action.id.clone(),
        label: action.label.clone(),
        description: action.description.clone().unwrap_or_default(),
        command: action.command.clone(),
        places: action.places.clone(),
        multi: action.multi,
        inputs: Vec::new(),
        confirm: match &action.confirm {
            None => EditorConfirm::No,
            Some(citadelle_core::Confirm::Yes) => EditorConfirm::Yes,
            Some(citadelle_core::Confirm::Message(message)) => EditorConfirm::Message {
                message: message.clone(),
            },
        },
        icon: action.icon.clone().unwrap_or_default(),
        layout: action.layout,
        shortcut: action.shortcut.clone().unwrap_or_default(),
        enabled: action.enabled,
        output: action.output,
        timeout: action.timeout.map(|seconds| seconds as i64),
        ai: action.ai,
        detach: action.detach,
    }
}

fn builtin(id: &str) -> citadelle_core::Action {
    citadelle_core::builtins()
        .into_iter()
        .find(|action| action.id == id)
        .unwrap()
}

#[test]
fn editing_a_built_in_writes_an_override_of_only_the_changed_fields() {
    let (folder, store) = store();
    let mut edited = fields_of(&builtin("builtin.fetch"));
    edited.label = "Fetch all".to_owned();
    edited.shortcut = "ctrl+alt+f".to_owned();

    store
        .save_editor_fields(&Target::User, &edited, false)
        .unwrap();

    assert_eq!(
        fs::read_to_string(folder.path().join("config.toml")).unwrap(),
        "[[action]]\nid = \"builtin.fetch\"\nlabel = \"Fetch all\"\nshortcut = \"ctrl+alt+f\"\n"
    );
}

#[test]
fn picking_a_built_ins_icon_and_layout_writes_both_as_an_override() {
    let (folder, store) = store();
    let mut edited = fields_of(&builtin("builtin.fetch"));
    edited.icon = "sparkles".to_owned();
    edited.layout = ActionLayout::IconOnly;

    store
        .save_editor_fields(&Target::User, &edited, false)
        .unwrap();

    assert_eq!(
        fs::read_to_string(folder.path().join("config.toml")).unwrap(),
        "[[action]]
id = \"builtin.fetch\"
icon = \"sparkles\"
layout = \"icon-only\"
"
    );
}

#[test]
fn picking_a_lucide_icon_for_a_built_in_writes_it_as_an_override() {
    let (folder, store) = store();
    let mut edited = fields_of(&builtin("builtin.fetch"));
    edited.icon = "git-fork".to_owned();

    store
        .save_editor_fields(&Target::User, &edited, false)
        .unwrap();

    assert_eq!(
        fs::read_to_string(folder.path().join("config.toml")).unwrap(),
        "[[action]]
id = \"builtin.fetch\"
icon = \"git-fork\"
"
    );
}

#[test]
fn a_new_action_leaves_the_default_layout_out() {
    let (folder, store) = store();
    let mut new = new_fields("deploy", "Deploy", "make deploy");
    new.icon = "arrow-up-from-line".to_owned();

    store.save_editor_fields(&Target::User, &new, true).unwrap();

    assert_eq!(
        fs::read_to_string(folder.path().join("config.toml")).unwrap(),
        "[[action]]
id = \"deploy\"
label = \"Deploy\"
command = \"make deploy\"
icon = \"arrow-up-from-line\"
"
    );
}

#[test]
fn hiding_the_label_without_an_icon_is_an_error_on_the_layout() {
    let mut new = new_fields("deploy", "Deploy", "make deploy");
    new.layout = ActionLayout::IconOnly;
    let checked = check(&new, true);
    assert_eq!(checked.errors["layout"], "A hidden label needs an icon");
}

#[test]
fn a_detached_action_with_a_timeout_is_an_error_on_the_timeout() {
    let mut new = new_fields("serve", "Serve", "npm start");
    (new.detach, new.timeout) = (true, Some(30));
    let checked = check(&new, true);
    assert_eq!(
        checked.errors["timeout"],
        "A detached action is never stopped, so it has no timeout"
    );
}

#[test]
fn turning_a_built_in_flag_back_to_its_default_writes_it_explicitly() {
    let (folder, store) = store();
    let cherry = builtin("builtin.cherry-pick");
    assert!(cherry.multi, "the fixture needs a multi built-in");
    let mut edited = fields_of(&cherry);
    edited.multi = false;
    edited.command = "git cherry-pick ${sha}".to_owned();

    store
        .save_editor_fields(&Target::User, &edited, false)
        .unwrap();

    let text = fs::read_to_string(folder.path().join("config.toml")).unwrap();
    assert!(text.contains("multi = false"), "{text}");
}

#[test]
fn clearing_a_user_action_field_removes_it_from_the_entry() {
    let (folder, store) = store();
    fs::write(
        folder.path().join("config.toml"),
        "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ndescription = \"Ships\"\ncommand = \"make deploy\"\n",
    )
    .unwrap();
    let mut edited = new_fields("deploy", "Deploy", "make deploy");
    edited.description = String::new();
    edited.timeout = Some(30);

    let written = store
        .save_editor_fields(&Target::User, &edited, false)
        .unwrap();

    assert_eq!(
        fs::read_to_string(folder.path().join("config.toml")).unwrap(),
        "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make deploy\"\ntimeout = 30\n"
    );
    assert_eq!(written.change.unwrap().writer, Writer::Editor);
}

fn input(name: &str, kind: EditorInputType) -> EditorInput {
    EditorInput {
        name: name.to_owned(),
        kind,
        title: String::new(),
        default: String::new(),
        options: Vec::new(),
        value: String::new(),
        checked: false,
    }
}

#[test]
fn inputs_from_the_table_are_written_as_the_config_reads_them() {
    let (folder, store) = store();
    let mut new = new_fields("reset", "Reset", "git reset --${mode} ${sha} ${force}");
    new.places = vec![Place::Commit];
    new.inputs = vec![
        EditorInput {
            title: "Mode".to_owned(),
            default: "mixed".to_owned(),
            options: vec!["soft".to_owned(), "mixed".to_owned(), String::new()],
            ..input("mode", EditorInputType::Choice)
        },
        EditorInput {
            value: "--force".to_owned(),
            checked: true,
            ..input("force", EditorInputType::Checkbox)
        },
    ];

    store.save_editor_fields(&Target::User, &new, true).unwrap();

    let text = fs::read_to_string(folder.path().join("config.toml")).unwrap();
    assert!(
        text.contains(
            "inputs = [{ name = \"mode\", type = \"choice\", title = \"Mode\", \
             options = [\"soft\", \"mixed\"], default = \"mixed\" }, \
             { name = \"force\", type = \"checkbox\", value = \"--force\", default = true }]"
        ),
        "{text}"
    );
    let again = store
        .save_editor_fields(&Target::User, &new, false)
        .unwrap();
    assert!(
        again.change.is_none(),
        "saving the same fields changes nothing"
    );
}

/// The editor fields check against the built-ins alone.
fn check(fields: &EditorFields, is_new: bool) -> citadelle_core::EditorCheck {
    let (_folder, store) = store();
    store.check_editor_fields(&Target::User, fields, is_new, &citadelle_core::builtins())
}

#[test]
fn a_valid_new_action_has_no_errors() {
    let checked = check(&new_fields("deploy", "Deploy", "make deploy ${repo}"), true);
    assert!(checked.errors.is_empty(), "{:?}", checked.errors);
    assert!(checked.warnings.is_empty());
    assert_eq!(checked.override_fields, None);
}

#[test]
fn a_missing_label_command_or_bad_id_is_an_error_on_its_field() {
    let checked = check(&new_fields("Deploy Now", "", ""), true);
    assert_eq!(checked.errors["label"], "A label is required");
    assert_eq!(checked.errors["command"], "A command is required");
    assert_eq!(
        checked.errors["id"],
        "Lowercase letters, digits and dashes, starting with a letter or digit"
    );
}

#[test]
fn an_unknown_variable_is_an_error_on_the_command() {
    let checked = check(&new_fields("deploy", "Deploy", "make ${target}"), true);
    assert_eq!(checked.errors["command"], "Unknown variable ${target}");
}

#[test]
fn an_input_named_like_a_built_in_variable_is_rejected() {
    let mut new = new_fields("deploy", "Deploy", "make ${sha}");
    new.inputs = vec![input("sha", EditorInputType::Text)];
    let checked = check(&new, true);
    assert_eq!(
        checked.errors["inputs"],
        "input \"sha\": the name is a built-in variable"
    );
}

#[test]
fn a_plural_variable_needs_multi() {
    let mut new = new_fields("pick", "Pick", "git cherry-pick ${shas}");
    new.places = vec![Place::Commit];
    let checked = check(&new, true);
    assert_eq!(
        checked.errors["multi"],
        "The command uses ${shas}: tick Works on several selected items"
    );
    new.multi = true;
    assert!(check(&new, true).errors.is_empty());
}

#[test]
fn a_new_action_with_an_existing_id_warns_that_saving_overrides_it() {
    let checked = check(&new_fields("builtin.fetch", "Fetch", "git fetch"), true);
    assert_eq!(
        checked.warnings["id"],
        "\"builtin.fetch\" already exists: saving overrides it"
    );
    assert!(checked.errors.is_empty(), "{:?}", checked.errors);
}

#[test]
fn a_place_that_can_never_fill_a_variable_is_always_greyed() {
    let mut new = new_fields("show", "Show", "git show ${sha} -- ${file}");
    new.places = vec![Place::Toolbar, Place::Commit, Place::Working, Place::File];
    let checked = check(&new, true);
    assert_eq!(
        checked.always_greyed,
        vec![
            citadelle_core::PlaceGap {
                place: Place::Commit,
                variable: "file".to_owned()
            },
            citadelle_core::PlaceGap {
                place: Place::Working,
                variable: "sha".to_owned()
            },
        ]
    );
}

#[test]
fn a_variable_no_ticked_place_can_fill_is_struck_through() {
    let mut new = new_fields("show", "Show", "git show");
    new.places = vec![Place::Commit];
    let checked = check(&new, true);
    assert_eq!(checked.unfillable, vec!["file", "files", "branch"]);
    new.places = vec![Place::Palette];
    assert!(check(&new, true).unfillable.is_empty());
}

fn diff(field: &str, before: Option<&str>, after: Option<&str>) -> citadelle_core::FieldDiff {
    citadelle_core::FieldDiff {
        field: field.to_owned(),
        before: before.map(str::to_owned),
        after: after.map(str::to_owned),
    }
}

#[test]
fn the_history_lists_each_change_newest_first_with_a_before_and_after_per_field() {
    let (_folder, store) = store();
    store
        .save_editor_fields(
            &Target::User,
            &new_fields("deploy", "Deploy", "make deploy"),
            true,
        )
        .unwrap();
    let mut edited = new_fields("deploy", "Ship", "make deploy");
    edited.multi = true;
    store
        .save_editor_fields(&Target::User, &edited, false)
        .unwrap();

    let history = store.history("deploy");

    assert_eq!(history.len(), 2);
    assert_eq!(
        history[0].fields,
        vec![
            diff("label", Some("\"Deploy\""), Some("\"Ship\"")),
            diff("multi", None, Some("true")),
        ]
    );
    assert!(history[0].undoable);
    assert_eq!(
        history[1].fields,
        vec![
            diff("label", None, Some("\"Deploy\"")),
            diff("command", None, Some("\"make deploy\"")),
        ]
    );
    assert!(!history[1].undoable, "only the newest change can be undone");
    assert_eq!(history[1].change.writer, Writer::Editor);
}

#[test]
fn a_review_shows_in_the_history_without_fields_or_undo() {
    let (_folder, store) = store();
    store
        .add(
            &Target::User,
            Writer::Mcp,
            "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"make deploy\"\n",
        )
        .unwrap();
    store.review("deploy").unwrap();

    let history = store.history("deploy");

    assert_eq!(history[0].change.writer, Writer::Review);
    assert!(history[0].fields.is_empty());
    assert!(!history[0].undoable);
    assert!(history[1].undoable, "a review never blocks the undo");
}

#[test]
fn editor_fields_read_as_the_action_they_would_save_for_a_test_run() {
    let (_folder, store) = store();
    let mut draft = new_fields("deploy", "Deploy", "make deploy ${sha}");
    draft.multi = true;
    draft.timeout = Some(5);

    let action = store.action_from_fields(&Target::User, &draft).unwrap();

    assert_eq!(action.command, "make deploy ${sha}");
    assert!(action.multi);
    assert_eq!(action.timeout, Some(5));
    assert!(
        store
            .action_from_fields(
                &Target::User,
                &new_fields("deploy", "Deploy", "make ${nope}")
            )
            .is_err()
    );
    let mut fetch = fields_of(&builtin("builtin.fetch"));
    fetch.command = "git fetch origin".to_owned();
    assert_eq!(
        store
            .action_from_fields(&Target::User, &fetch)
            .unwrap()
            .command,
        "git fetch origin"
    );
}

#[test]
fn disabling_a_built_in_writes_enabled_false_to_the_user_file() {
    let (folder, store) = store();

    let written = store.disable(&Target::User, "builtin.fetch").unwrap();

    assert_eq!(
        fs::read_to_string(folder.path().join("config.toml")).unwrap(),
        "[[action]]\nid = \"builtin.fetch\"\nenabled = false\n"
    );
    assert_eq!(written.change.unwrap().writer, Writer::Editor);
}

#[test]
fn reset_to_built_in_removes_the_override() {
    let (folder, store) = store();
    store.disable(&Target::User, "builtin.fetch").unwrap();

    store.reset_to_built_in("builtin.fetch").unwrap();

    assert_eq!(
        fs::read_to_string(folder.path().join("config.toml")).unwrap(),
        ""
    );
    assert_eq!(store.history("builtin.fetch").len(), 2);
}

fn preview_of(
    command: &str,
    multi: bool,
    selection: &citadelle_core::Selection,
) -> citadelle_core::Preview {
    citadelle_core::preview(
        command,
        multi,
        &citadelle_core::Context {
            repo: "C:/work/repo",
            head: Some("main"),
            selection,
            inputs: &[],
        },
    )
}

#[test]
fn the_preview_marks_filled_values_and_missing_variables() {
    use citadelle_core::Part;
    let selection = citadelle_core::Selection::Commits {
        shas: vec!["abc".to_owned()],
    };
    let preview = preview_of("git show ${sha}:${file} # ${head}", false, &selection);
    assert_eq!(
        preview.parts,
        vec![
            Part::Text {
                text: "git show ".to_owned()
            },
            Part::Filled {
                name: "sha".to_owned(),
                text: "'abc'".to_owned()
            },
            Part::Text {
                text: ":".to_owned()
            },
            Part::Missing {
                name: "file".to_owned()
            },
            Part::Text {
                text: " # ".to_owned()
            },
            Part::Filled {
                name: "head".to_owned(),
                text: "'main'".to_owned()
            },
        ]
    );
    assert_eq!(preview.status, "Greyed out: needs ${file}");
}

#[test]
fn the_preview_status_reads_runnable_or_several_items() {
    let one = citadelle_core::Selection::Commits {
        shas: vec!["abc".to_owned()],
    };
    assert_eq!(
        preview_of("git show ${sha}", false, &one).status,
        "Runnable"
    );
    let two = citadelle_core::Selection::Commits {
        shas: vec!["a".to_owned(), "b".to_owned()],
    };
    assert_eq!(
        preview_of("git show ${sha}", false, &two).status,
        "Greyed out: several items selected"
    );
    assert_eq!(
        preview_of("git cherry-pick ${shas}", true, &two).status,
        "Runnable"
    );
}

#[test]
fn a_shortcut_that_clashes_warns_who_holds_it() {
    let (_folder, store) = store();
    let mut new = new_fields("deploy", "Deploy", "make deploy");
    new.shortcut = "ctrl+p".to_owned();
    let checked = store.check_editor_fields(&Target::User, &new, true, &[]);
    assert_eq!(
        checked.warnings["shortcut"],
        "ctrl+p is reserved for Command palette"
    );

    let mut holder = builtin("builtin.fetch");
    holder.shortcut = Some("alt+ctrl+d".to_owned());
    new.shortcut = "ctrl+alt+d".to_owned();
    let checked = store.check_editor_fields(&Target::User, &new, true, &[holder]);
    assert_eq!(
        checked.warnings["shortcut"],
        "ctrl+alt+d is also the shortcut of Fetch"
    );
}

#[test]
fn a_malformed_shortcut_is_a_warning() {
    let mut new = new_fields("deploy", "Deploy", "make deploy");
    new.shortcut = "q".to_owned();
    let checked = check(&new, true);
    assert!(checked.warnings.contains_key("shortcut"));
    assert!(checked.errors.is_empty(), "{:?}", checked.errors);
}

#[test]
fn an_edited_built_in_lists_the_fields_its_override_writes() {
    let mut edited = fields_of(&builtin("builtin.fetch"));
    edited.label = "Fetch all".to_owned();
    edited.places = vec![Place::Toolbar];
    let checked = check(&edited, false);
    assert_eq!(
        checked.override_fields,
        Some(vec!["label".to_owned(), "places".to_owned()])
    );
    assert!(checked.errors.is_empty(), "{:?}", checked.errors);
}

#[test]
fn a_repo_draft_reads_as_a_repo_override_of_the_user_action() {
    use citadelle_core::{Layer, RepoFile};

    let (folder, store) = store();
    store
        .save_editor_fields(
            &Target::User,
            &new_fields("deploy", "Deploy", "make deploy"),
            true,
        )
        .unwrap();
    let repo = Target::Repo(RepoFile {
        path: folder.path().join(".citadelle.toml"),
        trust_key: "repo".into(),
    });
    let draft = new_fields("deploy", "Deploy", "make ship");

    assert!(
        store
            .check_editor_fields(&repo, &draft, false, &[])
            .errors
            .is_empty()
    );
    let action = store.action_from_fields(&repo, &draft).unwrap();

    assert_eq!(action.command, "make ship");
    assert_eq!(action.layer, Layer::User, "the repo entry overrides it");
}

#[test]
fn an_unknown_input_type_is_refused_rather_than_read_as_text() {
    let row = |kind: &str| {
        serde_json::from_value::<EditorInput>(serde_json::json!({
            "name": "when",
            "type": kind,
            "title": "When",
        }))
    };

    assert_eq!(row("branch").unwrap().kind, EditorInputType::Branch);
    assert!(row("date").is_err());
}
