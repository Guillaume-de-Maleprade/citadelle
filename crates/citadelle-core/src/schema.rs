//! The config schema (spec §6): places, variables per place, input types,
//! field rules and icon names. `citadelle schema` prints it; MCP
//! `describe_schema` returns the same content.

use serde::Serialize;

use crate::icons::{BUILT_IN, icon_packs};
use crate::model::Place;
use crate::parse::ACTION_KEYS;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Schema {
    /// Variables every command may use (`${repo}`, `${head}`).
    pub everywhere: Vec<&'static str>,
    pub places: Vec<PlaceSchema>,
    pub input_types: Vec<InputTypeSchema>,
    /// The `[[action]]` fields, in the order the spec lists them.
    pub fields: Vec<FieldSchema>,
    /// The client's own icons, written bare.
    pub icons: Vec<&'static str>,
    /// The icon packs, written `pack:name`; `list_icons` searches their names.
    pub icon_packs: Vec<IconPackSchema>,
    /// Rules that hold across fields.
    pub rules: Vec<&'static str>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IconPackSchema {
    pub name: &'static str,
    pub version: &'static str,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceSchema {
    pub name: &'static str,
    pub shows: &'static str,
    /// The variables this place adds to the everywhere ones.
    pub variables: Vec<&'static str>,
    pub notes: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputTypeSchema {
    pub name: &'static str,
    pub control: &'static str,
    pub value: &'static str,
    /// The keys an input of this type accepts.
    pub keys: Vec<&'static str>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldSchema {
    pub name: &'static str,
    #[serde(rename = "type")]
    pub kind: &'static str,
    /// `"yes"`, `"new actions"` or `"no"`.
    pub required: &'static str,
    pub meaning: &'static str,
}

/// The schema of version 1 (spec §6.1–§6.4).
pub fn schema() -> Schema {
    let place = |place: Place, shows, variables: &[&'static str], notes| PlaceSchema {
        name: place.as_str(),
        shows,
        variables: variables.to_vec(),
        notes,
    };
    let input = |name, control, value, keys: &[&'static str]| InputTypeSchema {
        name,
        control,
        value,
        keys: keys.to_vec(),
    };
    let fields = ACTION_KEYS
        .iter()
        .map(|name| {
            let (kind, required, meaning) = field(name);
            FieldSchema {
                name,
                kind,
                required,
                meaning,
            }
        })
        .collect();
    Schema {
        everywhere: vec!["repo", "head"],
        places: vec![
            place(
                Place::Toolbar,
                "buttons in the top bar",
                &[],
                "the current selection's variables, when it has any",
            ),
            place(
                Place::Palette,
                "the command palette",
                &[],
                "the current selection's variables, when it has any",
            ),
            place(
                Place::Commit,
                "a commit's context menu (history row, commit details)",
                &["sha", "shas"],
                "${shas} for multi actions, oldest first",
            ),
            place(
                Place::Working,
                "the working-directory row's context menu and the changes pane's background menu",
                &[],
                "",
            ),
            place(
                Place::File,
                "a file's context menu (in a commit's details or in a zone)",
                &["file", "files", "sha"],
                "${files} for multi actions, in list order; ${sha} when the file is shown inside a commit, unfilled in the working directory",
            ),
            place(
                Place::Branch,
                "a branch's context menu (branch tree, branch switcher list)",
                &["branch"],
                "the branch right-clicked, not the current one",
            ),
            place(
                Place::CommitBox,
                "small buttons in the commit box, next to Commit",
                &[],
                "greyed out with \"Nothing staged\" while the Staged zone is empty",
            ),
        ],
        input_types: vec![
            input(
                "text",
                "one-line text field; default prefills it",
                "the text",
                &["name", "type", "title", "default"],
            ),
            input(
                "choice",
                "radio list or dropdown over options; default picks one",
                "the chosen option",
                &["name", "type", "title", "default", "options"],
            ),
            input(
                "checkbox",
                "a checkbox; default = true ticks it",
                "value when ticked, nothing when not",
                &["name", "type", "title", "default", "value"],
            ),
            input(
                "branch",
                "picker over local branches",
                "the branch name",
                &["name", "type", "title", "default"],
            ),
        ],
        fields,
        icons: BUILT_IN.to_vec(),
        icon_packs: icon_packs()
            .iter()
            .map(|pack| IconPackSchema {
                name: pack.name,
                version: pack.version,
                count: pack.count(),
            })
            .collect(),
        rules: vec![
            "id matches [a-z0-9][a-z0-9-]*; the builtin. prefix is reserved",
            "an entry whose id exists in a lower layer is an override and sets only the fields it changes; list fields are replaced whole",
            "an entry with a new id must have label and command",
            "unknown keys are config errors",
            "an unknown ${name} in a command is a config error",
            "an input's value is usable as ${<input name>}; an input named like a built-in variable is a config error",
            "every substituted value is quoted for POSIX sh",
            "a malformed shortcut is a warning: the shortcut is ignored and the file still loads",
            "a repo file cannot have a [settings] table",
            "layout = \"icon-only\" needs an icon",
        ],
    }
}

/// Type, required and meaning of one action field (spec §6.1).
fn field(name: &str) -> (&'static str, &'static str, &'static str) {
    match name {
        "id" => ("string", "yes", "Stable short name. Never changes."),
        "label" => ("string", "new actions", "Display text."),
        "description" => (
            "string",
            "no",
            "One line, shown in the tooltip and searched by the palette.",
        ),
        "command" => (
            "string",
            "new actions",
            "One string run by Git for Windows' sh -c in the repo folder.",
        ),
        "places" => (
            "list of place names",
            "no",
            "Where it appears. Empty or missing: reachable only from the actions list, the CLI and the MCP server.",
        ),
        "multi" => (
            "bool",
            "no",
            "true lets it take several selected items. Default false.",
        ),
        "inputs" => (
            "list of tables",
            "no",
            "Values asked for in one dialog before the run.",
        ),
        "confirm" => (
            "bool or string",
            "no",
            "true, or a message. Asks before running.",
        ),
        "icon" => (
            "string",
            "no",
            "A bare name from the client's own icons (icons), or pack:name from an icon pack (iconPacks), e.g. lucide:git-fork; a pack's aliases work too. Search a pack's names with list_icons or `citadelle icons <pack> <search>`.",
        ),
        "layout" => (
            "\"icon-left\", \"icon-right\" or \"icon-only\"",
            "no",
            "Default \"icon-left\". How buttons arrange icon and label; context menus follow the side only. \"icon-only\" needs an icon and puts the label in the tooltip.",
        ),
        "shortcut" => ("string", "no", "One key combination."),
        "enabled" => (
            "bool",
            "no",
            "Default true. false: listed and editable, shown nowhere else, never runnable.",
        ),
        "output" => (
            "\"log\" or \"message\"",
            "no",
            "Default \"log\". \"message\": stdout replaces the commit box text.",
        ),
        "timeout" => (
            "integer seconds",
            "no",
            "Kill the run after N seconds. Missing: no limit.",
        ),
        "ai" => (
            "bool",
            "no",
            "Marks an AI action, off unless [settings] ai_actions = true.",
        ),
        _ => ("", "no", ""),
    }
}
