//! `citadelle actions …` and `citadelle changes …` (spec §30): reads of the
//! effective actions, and writes through the core operations (spec §29),
//! recorded with writer `cli`. `--repo` names the repo file to target; the
//! CLI never guesses it from its working folder.

use std::fs;
use std::io::Read;
use std::path::Path;

use citadelle_core::{ConfigStore, FieldChange, Writer, Written};
use serde::Serialize;

use crate::check::{self, Listed, actions_text, files_text, layer_name};
use crate::shared::{WrittenJson, find_action, json_line, target};
use crate::{Failure, Outcome};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ListJson {
    files: Vec<check::FileReport>,
    actions: Vec<Listed>,
}

pub fn list(repo: Option<&Path>, json: bool) -> Result<Outcome, Failure> {
    let store = ConfigStore::default();
    let loaded = check::load(&store, repo)?;
    let code = loaded.exit_code();
    let ai_actions = loaded.set.settings().ai_actions;
    let actions = loaded.listed(&store);
    let stdout = if json {
        json_line(&ListJson {
            files: loaded.files,
            actions,
        })
    } else {
        let errors: Vec<_> = loaded
            .files
            .into_iter()
            .filter(|file| file.error.is_some())
            .collect();
        files_text(&errors) + &actions_text(&actions, ai_actions)
    };
    Ok(Outcome { stdout, code })
}

pub fn get(id: &str, repo: Option<&Path>, json: bool) -> Result<Outcome, Failure> {
    let listed = find_action(id, repo)?;
    let stdout = if json {
        json_line(&listed)
    } else {
        detail(&listed)
    };
    Ok(Outcome { stdout, code: 0 })
}

/// Every field with its value and the layer it comes from.
fn detail(listed: &Listed) -> String {
    let action = &listed.action;
    // Every config field is one word, so its JSON key is its TOML name.
    let json = serde_json::to_value(action).expect("an action serializes");
    let value = |field: &str| -> String {
        match &json[field] {
            serde_json::Value::Null => "(none)".to_owned(),
            serde_json::Value::String(text) => text.clone(),
            other => other.to_string(),
        }
    };
    let width = action
        .field_sources
        .keys()
        .map(String::len)
        .max()
        .unwrap_or(0);
    let mut out = String::new();
    for (field, layer) in &action.field_sources {
        out.push_str(&format!(
            "{field:width$}  {}  ({})\n",
            value(field),
            layer_name(*layer)
        ));
    }
    let mut marks = Vec::new();
    if let Some(top) = action.overridden_by.last() {
        marks.push(format!("overridden by {}", layer_name(*top)));
    }
    if action.untrusted {
        marks.push("untrusted".to_owned());
    }
    if listed.unreviewed {
        marks.push("unreviewed".to_owned());
    }
    if !marks.is_empty() {
        out.push_str(&format!("\n{}\n", marks.join(", ")));
    }
    out
}

pub fn add(repo: Option<&Path>, from: Option<&Path>, json: bool) -> Result<Outcome, Failure> {
    let block = match from {
        Some(path) => fs::read_to_string(path).map_err(|error| {
            Failure::BadArgument(format!("Could not read {}: {error}", path.display()))
        })?,
        None => {
            let mut text = String::new();
            std::io::stdin()
                .read_to_string(&mut text)
                .map_err(|error| Failure::BadArgument(format!("Could not read stdin: {error}")))?;
            text
        }
    };
    let target = target(repo)?;
    let written = ConfigStore::default().add(&target, Writer::Cli, &block)?;
    Ok(written_outcome("Added", written, json))
}

pub fn update(
    id: &str,
    repo: Option<&Path>,
    set: &[String],
    unset: &[String],
    json: bool,
) -> Result<Outcome, Failure> {
    if set.is_empty() && unset.is_empty() {
        return Err(Failure::BadArgument(
            "Give at least one --set <field>=<toml value> or --unset <field>".to_owned(),
        ));
    }
    let mut changes = Vec::new();
    for pair in set {
        let Some((field, value)) = pair.split_once('=') else {
            return Err(Failure::BadArgument(format!(
                "--set {pair}: expected <field>=<toml value>"
            )));
        };
        changes.push(FieldChange::Set {
            field: field.trim().to_owned(),
            value: value.to_owned(),
        });
    }
    for field in unset {
        changes.push(FieldChange::Unset {
            field: field.trim().to_owned(),
        });
    }
    let target = target(repo)?;
    let written = ConfigStore::default().update(&target, Writer::Cli, id, &changes)?;
    Ok(written_outcome("Updated", written, json))
}

pub fn remove(id: &str, repo: Option<&Path>, json: bool) -> Result<Outcome, Failure> {
    let target = target(repo)?;
    let written = ConfigStore::default().remove(&target, Writer::Cli, id)?;
    Ok(written_outcome("Removed", written, json))
}

pub fn export(repo: Option<&Path>, json: bool) -> Result<Outcome, Failure> {
    let target = target(repo)?;
    let toml = ConfigStore::default().export(&target)?;
    let stdout = if json {
        json_line(&export_entries(&toml)?)
    } else {
        toml
    };
    Ok(Outcome { stdout, code: 0 })
}

/// The exported `[[action]]` entries, each as the JSON object of its fields.
fn export_entries(toml: &str) -> Result<Vec<serde_json::Value>, Failure> {
    #[derive(serde::Deserialize)]
    struct Entries {
        #[serde(default)]
        action: Vec<serde_json::Value>,
    }
    let entries: Entries = toml::from_str(toml).map_err(|error| {
        Failure::Refused(format!("Could not read the exported entries: {error}"))
    })?;
    Ok(entries.action)
}

pub fn import(file: &Path, repo: Option<&Path>, json: bool) -> Result<Outcome, Failure> {
    let text = fs::read_to_string(file).map_err(|error| {
        Failure::BadArgument(format!("Could not read {}: {error}", file.display()))
    })?;
    let target = target(repo)?;
    let (written, error) = ConfigStore::default().import(&target, Writer::Cli, &text);
    let stdout = if json {
        json_line(&written.iter().map(WrittenJson::from).collect::<Vec<_>>())
    } else {
        written
            .iter()
            .map(|written| written_text("Imported", written))
            .collect()
    };
    match error {
        None => Ok(Outcome { stdout, code: 0 }),
        Some(error) => {
            // What was imported before the refusal stays; say so, then fail.
            print!("{stdout}");
            Err(error.into())
        }
    }
}

pub fn changes_list(action: Option<&str>, json: bool) -> Result<Outcome, Failure> {
    let changes = ConfigStore::default().changes(action);
    let stdout = if json {
        json_line(&changes)
    } else {
        changes
            .iter()
            .map(|change| {
                let what = match (change.before.is_empty(), change.after.is_empty()) {
                    (true, _) => "added",
                    (_, true) => "removed",
                    _ => "changed",
                };
                let undo = change
                    .undoes
                    .as_ref()
                    .map(|id| format!(" (undoes {id})"))
                    .unwrap_or_default();
                format!(
                    "{}  {}  {:4}  {} {what} in {}{undo}\n",
                    change.id,
                    change.time,
                    change.writer.as_str(),
                    change.action,
                    change.file
                )
            })
            .collect()
    };
    Ok(Outcome { stdout, code: 0 })
}

pub fn changes_undo(change_id: &str, json: bool) -> Result<Outcome, Failure> {
    let written = ConfigStore::default().undo(change_id, Writer::Cli)?;
    Ok(written_outcome("Undid", written, json))
}

fn written_outcome(verb: &str, written: Written, json: bool) -> Outcome {
    let stdout = if json {
        json_line(&WrittenJson::from(&written))
    } else {
        written_text(verb, &written)
    };
    Outcome { stdout, code: 0 }
}

fn written_text(verb: &str, written: &Written) -> String {
    let Some(change) = &written.change else {
        return format!("Nothing to change in {}\n", written.file);
    };
    let now = match &written.action {
        Some(action) => format!(
            "now \"{}\" ({}{})",
            action.label,
            layer_name(action.layer),
            action
                .overridden_by
                .last()
                .map(|top| format!(", overridden by {}", layer_name(*top)))
                .unwrap_or_default()
        ),
        None => "now gone".to_owned(),
    };
    format!(
        "{verb} {} in {}: {now}\nConfig change {}\n",
        change.action, written.file, change.id
    )
}
