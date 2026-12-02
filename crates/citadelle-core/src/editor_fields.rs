//! The action editor's fields (spec §33.2): every field as the dialog holds
//! it, turned into the `[[action]]` block a new action writes, or into the
//! field changes an edit writes.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use toml_edit::{Array, InlineTable, Table, Value};

use crate::model::{
    Action, ActionEntry, ActionLayout, Confirm, Input, InputKind, Layer, Output, Place,
};
use crate::parse::{ACTION_KEYS, BUILT_IN_VARIABLES, parse_layer, valid_id, variables};
use crate::shortcut::{RESERVED, canonical};
use crate::store::FieldChange;

/// Every field of one action, as the editor shows it. Empty text is a field
/// left out.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorFields {
    pub id: String,
    pub label: String,
    pub description: String,
    pub command: String,
    pub places: Vec<Place>,
    pub multi: bool,
    pub inputs: Vec<EditorInput>,
    pub confirm: EditorConfirm,
    pub icon: String,
    pub layout: ActionLayout,
    pub shortcut: String,
    pub enabled: bool,
    pub output: Output,
    /// Seconds; `None` for no limit. Not above 0 is an error.
    pub timeout: Option<i64>,
    pub ai: bool,
    pub detach: bool,
}

/// One row of the inputs table: `default` is a text default (text, branch)
/// or the chosen default option (choice); a checkbox has `value` and `checked`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorInput {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: EditorInputType,
    pub title: String,
    #[serde(default)]
    pub default: String,
    #[serde(default)]
    pub options: Vec<String>,
    #[serde(default)]
    pub value: String,
    #[serde(default)]
    pub checked: bool,
}

/// An input row's type, as the inputs table picks it (spec §6.4). An unknown
/// type is refused when the fields are read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EditorInputType {
    Text,
    Choice,
    Checkbox,
    Branch,
}

/// Confirm: No, Yes, or Yes with a message.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum EditorConfirm {
    No,
    Yes,
    Message { message: String },
}

/// The field names in spec order, `id` left out.
const FIELDS: &[&str] = ACTION_KEYS
    .split_first()
    .expect("ACTION_KEYS starts with id")
    .1;

/// What the editor shows about its fields as they are typed (spec §33.2). An error
/// blocks Save; a warning doesn't.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorCheck {
    /// By field name (`label`, `id`, `command`, `multi`, `inputs`, …);
    /// `form` for one no field owns.
    pub errors: BTreeMap<String, String>,
    pub warnings: BTreeMap<String, String>,
    /// Ticked places that can never fill a variable the command needs.
    pub always_greyed: Vec<PlaceGap>,
    /// The selection variables no ticked place can fill: their chips are
    /// struck through.
    pub unfillable: Vec<String>,
    /// For an action from a lower layer, the fields its override writes.
    pub override_fields: Option<Vec<String>>,
}

/// A ticked place and the first variable it can never fill.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceGap {
    pub place: Place,
    pub variable: String,
}

/// The selection variables, in the order chips show them.
const SELECTION_VARIABLES: &[&str] = &["sha", "shas", "file", "files", "branch"];

/// The selection variables `place` can fill (spec §6.2); the toolbar and
/// the palette take whatever the current selection has.
fn fills(place: Place) -> &'static [&'static str] {
    match place {
        Place::Toolbar | Place::Palette => SELECTION_VARIABLES,
        Place::Commit => &["sha", "shas"],
        Place::File => &["file", "files", "sha"],
        Place::Branch => &["branch"],
        Place::Working | Place::CommitBox => &[],
    }
}

/// Checks `fields` as the file they save to (a `layer` file) would load it.
/// `lower` is the effective actions below that file; `existing` every
/// effective action.
pub(crate) fn check_editor_fields(
    fields: &EditorFields,
    layer: Layer,
    lower: &[Action],
    existing: &[Action],
    is_new: bool,
) -> EditorCheck {
    let mut check = EditorCheck::default();
    let errors = &mut check.errors;
    if fields.label.trim().is_empty() {
        errors.insert("label".to_owned(), "A label is required".to_owned());
    }
    if fields.command.trim().is_empty() {
        errors.insert("command".to_owned(), "A command is required".to_owned());
    }
    let id = fields.id.strip_prefix("builtin.").unwrap_or(&fields.id);
    if fields.id.is_empty() {
        errors.insert("id".to_owned(), "An id is required".to_owned());
    } else if !valid_id(id) {
        errors.insert(
            "id".to_owned(),
            "Lowercase letters, digits and dashes, starting with a letter or digit".to_owned(),
        );
    }
    let inputs: Vec<&str> = fields
        .inputs
        .iter()
        .map(|input| input.name.as_str())
        .collect();
    let used = variables(&fields.command);
    if let Some(unknown) = used
        .iter()
        .find(|name| !BUILT_IN_VARIABLES.contains(name) && !inputs.contains(name))
    {
        errors
            .entry("command".to_owned())
            .or_insert_with(|| format!("Unknown variable ${{{unknown}}}"));
    }
    if !fields.multi
        && let Some(plural) = used.iter().find(|name| ["shas", "files"].contains(name))
    {
        errors.insert(
            "multi".to_owned(),
            format!("The command uses ${{{plural}}}: tick Works on several selected items"),
        );
    }
    let loaded = parse_layer("<form>", &fields_block(fields), layer, lower);
    match &loaded {
        Err(error) => {
            let text = error.to_string();
            let prefix = format!("action \"{}\": ", fields.id);
            let (field, message) = text
                .find(&prefix)
                .map(|at| &text[at + prefix.len()..])
                .and_then(|rest| rest.split_once(": "))
                .unwrap_or(("form", text.as_str()));
            errors
                .entry(field.to_owned())
                .or_insert_with(|| message.to_owned());
        }
        Ok(file) => {
            if let Some(warning) = file.warnings.first() {
                let message = warning
                    .split_once("shortcut: ")
                    .map_or(warning.as_str(), |w| w.1);
                check
                    .warnings
                    .insert("shortcut".to_owned(), message.to_owned());
            } else if let Some(clash) = shortcut_clash(fields, existing) {
                check.warnings.insert("shortcut".to_owned(), clash);
            }
        }
    }
    if is_new && existing.iter().any(|action| action.id == fields.id) {
        check.warnings.insert(
            "id".to_owned(),
            format!("\"{}\" already exists: saving overrides it", fields.id),
        );
    }

    let needed: Vec<&str> = used
        .iter()
        .copied()
        .filter(|name| SELECTION_VARIABLES.contains(name) && !inputs.contains(name))
        .collect();
    check.always_greyed = fields
        .places
        .iter()
        .filter_map(|&place| {
            let missing = needed.iter().find(|name| !fills(place).contains(name))?;
            Some(PlaceGap {
                place,
                variable: (*missing).to_owned(),
            })
        })
        .collect();
    check.unfillable = SELECTION_VARIABLES
        .iter()
        .filter(|name| {
            !fields
                .places
                .iter()
                .any(|&place| fills(place).contains(name))
        })
        .map(|name| (*name).to_owned())
        .collect();
    check.override_fields = lower
        .iter()
        .find(|action| action.id == fields.id)
        .map(|below| {
            fields_changes(below, fields)
                .into_iter()
                .map(|change| match change {
                    FieldChange::Set { field, .. } | FieldChange::Unset { field } => field,
                })
                .collect()
        });
    check
}

/// One field a config change touched, each side as TOML writes it; `None`
/// where the entry didn't set it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldDiff {
    pub field: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

/// The fields that differ between two `[[action]]` blocks, in spec order.
pub(crate) fn field_diffs(before: &str, after: &str) -> Vec<FieldDiff> {
    let (before, after) = (field_texts(before), field_texts(after));
    FIELDS
        .iter()
        .filter_map(|&field| {
            let (old, new) = (before.get(field).cloned(), after.get(field).cloned());
            (old != new).then(|| FieldDiff {
                field: field.to_owned(),
                before: old,
                after: new,
            })
        })
        .collect()
}

/// Each field an `[[action]]` block sets, as its value's text.
fn field_texts(block: &str) -> BTreeMap<String, String> {
    let Ok(table) = crate::entry::parse_block(block) else {
        return BTreeMap::new();
    };
    table
        .iter()
        .filter_map(|(key, item)| {
            let mut value = item.as_value()?.clone();
            value.decor_mut().clear();
            Some((key.to_owned(), value.to_string()))
        })
        .collect()
}

/// Who already holds the fields' (well-formed) shortcut: a reserved key or
/// another action.
fn shortcut_clash(fields: &EditorFields, existing: &[Action]) -> Option<String> {
    if fields.shortcut.is_empty() {
        return None;
    }
    let key = canonical(&fields.shortcut);
    if let Some((_, holder)) = RESERVED
        .iter()
        .find(|(reserved, _)| canonical(reserved) == key)
    {
        return Some(format!("{} is reserved for {holder}", fields.shortcut));
    }
    existing
        .iter()
        .filter(|action| action.id != fields.id)
        .find(|action| action.shortcut.as_deref().map(canonical) == Some(key.clone()))
        .map(|holder| {
            format!(
                "{} is also the shortcut of {}",
                fields.shortcut, holder.label
            )
        })
}

/// The `[[action]]` block a new action from `fields` writes: the id, then
/// every field that isn't empty or at its default.
pub fn fields_block(fields: &EditorFields) -> String {
    let mut table = Table::new();
    table["id"] = toml_edit::value(fields.id.as_str());
    for (field, value) in values(fields) {
        if let Some(value) = value.filter(|value| !is_default(field, value)) {
            table[field] = toml_edit::Item::Value(value);
        }
    }
    crate::entry::block(&table)
}

/// The changes that make `action` read as `fields`: a field whose value
/// differs is set, or unset when `fields` leaves it out.
pub fn fields_changes(action: &Action, fields: &EditorFields) -> Vec<FieldChange> {
    let before = action_values(action);
    values(fields)
        .into_iter()
        .zip(before)
        .filter(|((_, after), (_, before))| text(after) != text(before))
        .map(|((field, after), _)| match after {
            Some(value) => FieldChange::Set {
                field: field.to_owned(),
                value: value.to_string(),
            },
            None => FieldChange::Unset {
                field: field.to_owned(),
            },
        })
        .collect()
}

fn text(value: &Option<Value>) -> Option<String> {
    value.as_ref().map(Value::to_string)
}

/// Whether `value` is what a missing `field` means, so a new action leaves it out.
fn is_default(field: &str, value: &Value) -> bool {
    match field {
        "places" | "inputs" => value.as_array().is_some_and(Array::is_empty),
        "multi" | "ai" | "detach" => value.as_bool() == Some(false),
        "enabled" => value.as_bool() == Some(true),
        "output" => value.as_str() == Some("log"),
        "layout" => value.as_str() == Some(ActionLayout::IconLeft.as_str()),
        _ => false,
    }
}

/// The editor's fields as TOML values, in `FIELDS` order; `None` for a field
/// left out.
fn values(fields: &EditorFields) -> Vec<(&'static str, Option<Value>)> {
    let mut values = entry_values(&fields_entry(fields));
    for (field, value) in &mut values {
        if *field == "timeout" {
            *value = fields.timeout.map(Value::from);
        }
    }
    values
}

fn action_values(action: &Action) -> Vec<(&'static str, Option<Value>)> {
    entry_values(&ActionEntry {
        id: action.id.clone(),
        line: 0,
        label: Some(action.label.clone()),
        description: action.description.clone(),
        command: Some(action.command.clone()),
        places: Some(action.places.clone()),
        multi: Some(action.multi),
        inputs: Some(action.inputs.clone()),
        confirm: action.confirm.clone(),
        icon: action.icon.clone(),
        layout: Some(action.layout),
        shortcut: action.shortcut.clone(),
        shortcut_warning: None,
        enabled: Some(action.enabled),
        output: Some(action.output),
        timeout: action.timeout,
        ai: Some(action.ai),
        detach: Some(action.detach),
    })
}

/// The fields as one file entry setting every field they hold; `values` takes
/// the timeout from the fields themselves, as given.
fn fields_entry(fields: &EditorFields) -> ActionEntry {
    let some = |text: &str| (!text.is_empty()).then(|| text.to_owned());
    ActionEntry {
        id: fields.id.clone(),
        line: 0,
        label: Some(fields.label.clone()),
        description: some(&fields.description),
        command: Some(fields.command.clone()),
        places: Some(fields.places.clone()),
        multi: Some(fields.multi),
        inputs: Some(fields.inputs.iter().map(input_of).collect()),
        confirm: match &fields.confirm {
            EditorConfirm::No => None,
            EditorConfirm::Yes => Some(Confirm::Yes),
            EditorConfirm::Message { message } => Some(Confirm::Message(message.clone())),
        },
        icon: some(&fields.icon),
        layout: Some(fields.layout),
        shortcut: some(&fields.shortcut),
        shortcut_warning: None,
        enabled: Some(fields.enabled),
        output: Some(fields.output),
        timeout: None,
        ai: Some(fields.ai),
        detach: Some(fields.detach),
    }
}

fn input_of(input: &EditorInput) -> Input {
    let some = |text: &str| (!text.is_empty()).then(|| text.to_owned());
    let kind = match input.kind {
        EditorInputType::Choice => InputKind::Choice {
            options: input
                .options
                .iter()
                .filter(|option| !option.is_empty())
                .cloned()
                .collect(),
            default: some(&input.default),
        },
        EditorInputType::Checkbox => InputKind::Checkbox {
            value: input.value.clone(),
            default: input.checked,
        },
        EditorInputType::Branch => InputKind::Branch {
            default: some(&input.default),
        },
        EditorInputType::Text => InputKind::Text {
            default: some(&input.default),
        },
    };
    Input {
        name: input.name.clone(),
        title: some(&input.title),
        kind,
    }
}

fn entry_values(entry: &ActionEntry) -> Vec<(&'static str, Option<Value>)> {
    let string = |text: &Option<String>| text.as_deref().map(Value::from);
    FIELDS
        .iter()
        .map(|&field| {
            let value = match field {
                "label" => string(&entry.label),
                "description" => string(&entry.description),
                "command" => string(&entry.command),
                "places" => entry.places.as_ref().map(|places| {
                    Value::Array(places.iter().map(|place| place.as_str()).collect())
                }),
                "multi" => entry.multi.map(Value::from),
                "inputs" => entry
                    .inputs
                    .as_ref()
                    .map(|inputs| Value::Array(inputs.iter().map(input_value).collect())),
                "confirm" => entry.confirm.as_ref().map(|confirm| match confirm {
                    Confirm::Yes => Value::from(true),
                    Confirm::Message(message) => Value::from(message.as_str()),
                }),
                "icon" => string(&entry.icon),
                "layout" => entry.layout.map(|layout| Value::from(layout.as_str())),
                "shortcut" => string(&entry.shortcut),
                "enabled" => entry.enabled.map(Value::from),
                "output" => entry.output.map(|output| {
                    Value::from(match output {
                        Output::Log => "log",
                        Output::Message => "message",
                    })
                }),
                "timeout" => entry.timeout.map(|seconds| Value::from(seconds as i64)),
                "ai" => entry.ai.map(Value::from),
                "detach" => entry.detach.map(Value::from),
                _ => unreachable!("every field is matched"),
            };
            (field, value)
        })
        .collect()
}

fn input_value(input: &Input) -> Value {
    let mut table = InlineTable::new();
    table.insert("name", input.name.as_str().into());
    let (kind, default) = match &input.kind {
        InputKind::Text { default } => ("text", default.clone()),
        InputKind::Branch { default } => ("branch", default.clone()),
        InputKind::Choice { default, .. } => ("choice", default.clone()),
        InputKind::Checkbox { .. } => ("checkbox", None),
    };
    table.insert("type", kind.into());
    if let Some(title) = &input.title {
        table.insert("title", title.as_str().into());
    }
    match &input.kind {
        InputKind::Choice { options, .. } => {
            table.insert(
                "options",
                Value::Array(options.iter().map(String::as_str).collect()),
            );
        }
        InputKind::Checkbox { value, default } => {
            table.insert("value", value.as_str().into());
            if *default {
                table.insert("default", true.into());
            }
        }
        _ => {}
    }
    if let Some(default) = default {
        table.insert("default", default.as_str().into());
    }
    Value::InlineTable(table)
}
