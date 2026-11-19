//! The work behind each MCP tool (spec §31.1), free of `rmcp`: arguments in,
//! JSON text or a refusal's message out. Writes go through the same core
//! operations as the CLI (spec §29), recorded with writer `mcp`.

use std::collections::BTreeMap;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use citadelle_core::{
    ConfigStore, Context, FieldChange, InputValue, Selection, Target, Trust, WriteError, Writer,
    fill_inputs, hash_repo_file, load_trust_history, resolve,
};
use citadelle_git::Repo;
use citadelle_git::run::{self, OutputLine, RunSpec, Stream};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use toml_edit::{Array, ArrayOfTables, DocumentMut, InlineTable, Item, Table};

use crate::Failure;
use crate::check;
use crate::open;
use crate::shared::{self, WrittenJson, find_action, json_text};

type Answer = Result<String, String>;

#[derive(Deserialize, JsonSchema)]
pub struct RepoArgs {
    /// A folder inside the repo whose repo file to read too.
    pub repo: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
pub struct IdArgs {
    /// The action id.
    pub id: String,
    /// A folder inside the repo whose repo file to read too.
    pub repo: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
pub struct ActionArgs {
    /// The [[action]] fields, `id` included, as describe_schema lists them.
    pub action: Map<String, Value>,
    /// "user" (default) or "repo".
    pub target: Option<String>,
    /// The repo whose repo file `target: "repo"` writes.
    pub repo: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
pub struct UpdateArgs {
    /// The action id.
    pub id: String,
    /// Field name to new value; null removes the field from the entry.
    pub fields: Map<String, Value>,
    /// "user" (default) or "repo".
    pub target: Option<String>,
    /// The repo whose repo file `target: "repo"` writes.
    pub repo: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
pub struct ChangeTargetArgs {
    /// The action id.
    pub id: String,
    /// "user" (default) or "repo".
    pub target: Option<String>,
    /// The repo whose repo file `target: "repo"` writes.
    pub repo: Option<String>,
}

/// What fills the selection variables, as the window's selection would.
#[derive(Deserialize, JsonSchema, Default)]
pub struct Values {
    /// `${sha}`: one commit; with `file`/`files`, the commit they show in.
    pub sha: Option<String>,
    /// `${shas}`: several commits, in the order the command takes them.
    pub shas: Option<Vec<String>>,
    /// `${file}`: one file, relative to the repo folder.
    pub file: Option<String>,
    /// `${files}`: several files, in the order the command takes them.
    pub files: Option<Vec<String>>,
    /// `${branch}`: a branch name.
    pub branch: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
pub struct RunArgs {
    /// The action id.
    pub id: String,
    /// The repo folder to run in.
    pub repo: String,
    /// The selection variables to fill.
    #[serde(default)]
    pub values: Values,
    /// Input name to value: text, a choice option, or true/false for a checkbox.
    #[serde(default)]
    pub inputs: BTreeMap<String, Value>,
    /// Return the resolved command without running it.
    #[serde(default)]
    pub dry_run: bool,
    /// The user has seen the command and the confirm message and agreed.
    #[serde(default)]
    pub confirmed: bool,
}

#[derive(Deserialize, JsonSchema)]
pub struct ChangesArgs {
    /// Only this action's changes.
    pub action: Option<String>,
}

#[derive(Deserialize, JsonSchema)]
pub struct ChangeArgs {
    /// The config change id, from list_changes.
    pub change_id: String,
}

#[derive(Deserialize, JsonSchema)]
pub struct IconsArgs {
    /// The icon pack, e.g. "lucide"; omit for the client's own icons.
    pub pack: Option<String>,
    /// Part of a name or an alias; omit to list every icon.
    #[serde(default)]
    pub query: String,
}

#[derive(Deserialize, JsonSchema)]
pub struct ReviewArgs {
    /// A folder inside the repo whose repo file to review.
    pub repo: String,
}

#[derive(Deserialize, JsonSchema)]
pub struct OpenArgs {
    /// The repo folder.
    pub path: String,
}

#[derive(Deserialize, JsonSchema)]
pub struct ReviewPromptArgs {
    /// A repo whose repo file's actions to include.
    pub repo: Option<String>,
    /// Only these action ids, separated by commas.
    pub ids: Option<String>,
}

fn write_message(error: WriteError) -> String {
    Failure::from(error).into_message()
}

fn target(target: Option<&str>, repo: Option<&str>) -> Result<Target, String> {
    match target.unwrap_or("user") {
        "user" => shared::target(None).map_err(Failure::into_message),
        "repo" => {
            let repo =
                repo.ok_or("target \"repo\" needs `repo`, the repo whose repo file to write")?;
            shared::target(Some(Path::new(repo))).map_err(Failure::into_message)
        }
        other => Err(format!(
            "target: expected \"user\" or \"repo\", got \"{other}\""
        )),
    }
}

/// A JSON value as the TOML value a config file writes.
fn toml_value(field: &str, value: &Value) -> Result<toml_edit::Value, String> {
    Ok(match value {
        Value::Null => return Err(format!("{field}: null is not a TOML value")),
        Value::Bool(value) => (*value).into(),
        Value::Number(number) => match number.as_i64() {
            Some(int) => int.into(),
            None => number.as_f64().unwrap_or_default().into(),
        },
        Value::String(text) => text.as_str().into(),
        Value::Array(items) => {
            let mut array = Array::new();
            for item in items {
                array.push(toml_value(field, item)?);
            }
            array.into()
        }
        Value::Object(map) => {
            let mut table = InlineTable::new();
            for (key, item) in map {
                table.insert(key, toml_value(&format!("{field}.{key}"), item)?);
            }
            table.into()
        }
    })
}

/// The `[[action]]` block an action object writes, `id` first.
fn action_block(action: &Map<String, Value>) -> Result<String, String> {
    let mut table = Table::new();
    let mut fields: Vec<_> = action.iter().collect();
    fields.sort_by_key(|(key, _)| *key != "id");
    for (field, value) in fields {
        table.insert(field, Item::Value(toml_value(field, value)?));
    }
    let mut tables = ArrayOfTables::new();
    tables.push(table);
    let mut document = DocumentMut::new();
    document.insert("action", Item::ArrayOfTables(tables));
    Ok(document.to_string())
}

pub fn describe_schema() -> Answer {
    Ok(json_text(&citadelle_core::schema()))
}

pub fn list_icons(args: IconsArgs) -> Answer {
    let icons = citadelle_core::list_icons(args.pack.as_deref(), &args.query)?;
    Ok(json_text(&json!({ "pack": args.pack, "icons": icons })))
}

pub fn list_actions(args: RepoArgs) -> Answer {
    let store = ConfigStore::default();
    let loaded =
        check::load(&store, args.repo.as_deref().map(Path::new)).map_err(Failure::into_message)?;
    let ai_actions = loaded.set.settings().ai_actions;
    let actions = loaded.listed(&store);
    Ok(json_text(&json!({
        "files": loaded.files,
        "aiActions": ai_actions,
        "actions": actions,
    })))
}

pub fn get_action(args: IdArgs) -> Answer {
    let listed = find_action(&args.id, args.repo.as_deref().map(Path::new))
        .map_err(Failure::into_message)?;
    Ok(json_text(&listed))
}

pub fn add_action(args: ActionArgs) -> Answer {
    let target = target(args.target.as_deref(), args.repo.as_deref())?;
    let block = action_block(&args.action)?;
    let written = ConfigStore::default()
        .add(&target, Writer::Mcp, &block)
        .map_err(write_message)?;
    Ok(json_text(&WrittenJson::from(&written)))
}

pub fn update_action(args: UpdateArgs) -> Answer {
    if args.fields.is_empty() {
        return Err("fields: give at least one field to change".to_owned());
    }
    let target = target(args.target.as_deref(), args.repo.as_deref())?;
    let changes = args
        .fields
        .iter()
        .map(|(field, value)| {
            Ok(match value {
                Value::Null => FieldChange::Unset {
                    field: field.clone(),
                },
                value => FieldChange::Set {
                    field: field.clone(),
                    value: toml_value(field, value)?.to_string(),
                },
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
    let written = ConfigStore::default()
        .update(&target, Writer::Mcp, &args.id, &changes)
        .map_err(write_message)?;
    Ok(json_text(&WrittenJson::from(&written)))
}

pub fn remove_action(args: ChangeTargetArgs) -> Answer {
    let target = target(args.target.as_deref(), args.repo.as_deref())?;
    let written = ConfigStore::default()
        .remove(&target, Writer::Mcp, &args.id)
        .map_err(|error| {
            write_message(error).replace(
                "set enabled = false",
                "set enabled: false with update_action",
            )
        })?;
    Ok(json_text(&WrittenJson::from(&written)))
}

/// The selection `values` stand for, as the window would have it.
fn selection(values: Values) -> Result<Selection, String> {
    let Values {
        sha,
        shas,
        file,
        files,
        branch,
    } = values;
    let one_of = |one: Option<String>, many: Option<Vec<String>>, names: &str| match (one, many) {
        (Some(_), Some(_)) => Err(format!("values: give {names}, not both")),
        (Some(one), None) => Ok(Some(vec![one])),
        (None, many) => Ok(many),
    };
    let files = one_of(file, files, "file or files")?;
    if let Some(branch) = branch {
        if sha.is_some() || shas.is_some() || files.is_some() {
            return Err("values: a branch can't be given with commits or files".to_owned());
        }
        return Ok(Selection::Branch { branch });
    }
    if let Some(files) = files {
        if shas.is_some() {
            return Err("values: files show in one commit; give sha, not shas".to_owned());
        }
        return Ok(Selection::Files { files, sha });
    }
    Ok(match one_of(sha, shas, "sha or shas")? {
        Some(shas) => Selection::Commits { shas },
        None => Selection::Nothing,
    })
}

pub fn run_action(args: RunArgs) -> Answer {
    let store = ConfigStore::default();
    let repo_path = Path::new(&args.repo);
    let repo = Repo::open(repo_path).map_err(|error| error.to_string())?;
    let loaded = check::load(&store, Some(repo_path)).map_err(Failure::into_message)?;
    let id = &args.id;
    let action = loaded
        .set
        .actions()
        .into_iter()
        .find(|action| &action.id == id)
        .ok_or_else(|| format!("No action \"{id}\""))?;

    let mut given = BTreeMap::new();
    for (name, value) in args.inputs {
        if !action.inputs.iter().any(|input| input.name == name) {
            return Err(format!("action \"{id}\" has no input \"{name}\""));
        }
        let value = match value {
            Value::Bool(ticked) => InputValue::Ticked(ticked),
            Value::String(text) => InputValue::Text(text),
            other => InputValue::Text(other.to_string()),
        };
        given.insert(name, value);
    }
    let selection = selection(args.values)?;
    let head = repo.head().ok().flatten();
    let inputs = fill_inputs(&action.inputs, &given);
    let command = resolve(
        &action.command,
        action.multi,
        &Context {
            repo: &repo.root,
            head: head.as_deref(),
            selection: &selection,
            inputs: &inputs,
        },
    )
    .map_err(|greyed| format!("action \"{id}\" can't run: {greyed}"))?;

    if args.dry_run {
        return Ok(json_text(&json!({ "command": command })));
    }
    if action.untrusted {
        return Err(format!(
            "action \"{id}\" comes from a repo file the user hasn't trusted, so it doesn't run. \
             Call review_repo_file to see it; the user trusts it in the Citadelle window. \
             dry_run: true still shows the command."
        ));
    }
    if action.ai && !loaded.set.settings().ai_actions {
        return Err(format!(
            "action \"{id}\" is an AI action and AI actions are off in the user's settings"
        ));
    }
    if let Some(confirm) = &action.confirm
        && !args.confirmed
    {
        let note = match confirm {
            citadelle_core::Confirm::Yes => String::new(),
            citadelle_core::Confirm::Message(text) => format!("\nConfirm message: {text}"),
        };
        return Err(format!(
            "action \"{id}\" asks for confirmation. Show the user this command and, once they \
             agree, call run_action again with confirmed: true.\nCommand: {command}{note}"
        ));
    }

    let lines = Arc::new(Mutex::new(Vec::<OutputLine>::new()));
    let sink = Arc::clone(&lines);
    let handle = run::start(
        RunSpec {
            command: command.clone(),
            dir: repo.root.clone().into(),
            timeout: action.timeout.map(Duration::from_secs),
            keep_stdout: false,
        },
        move |line| sink.lock().expect("the lines lock").push(line),
    )
    .map_err(|error| error.to_string())?;
    let end = handle.wait();
    let lines = lines.lock().expect("the lines lock");
    let text = |stream: Stream| {
        lines
            .iter()
            .filter(|line| line.stream == stream)
            .map(|line| line.text.as_str())
            .collect::<Vec<_>>()
            .join("\n")
    };
    let exit_code = match end.outcome {
        run::RunOutcome::Exited { code } => Some(code),
        _ => None,
    };
    Ok(json_text(&json!({
        "command": command,
        "stdout": text(Stream::Stdout),
        "stderr": text(Stream::Stderr),
        "exitCode": exit_code,
        "outcome": end.outcome,
    })))
}

pub fn list_changes(args: ChangesArgs) -> Answer {
    Ok(json_text(
        &ConfigStore::default().changes(args.action.as_deref()),
    ))
}

pub fn undo_change(args: ChangeArgs) -> Answer {
    let written = ConfigStore::default()
        .undo(&args.change_id, Writer::Mcp)
        .map_err(write_message)?;
    Ok(json_text(&WrittenJson::from(&written)))
}

pub fn review_repo_file(args: ReviewArgs) -> Answer {
    let store = ConfigStore::default();
    let repo_path = Path::new(&args.repo);
    let repo_file = check::repo_file(repo_path).map_err(Failure::into_message)?;
    let file = repo_file.path.display().to_string().replace('\\', "/");
    let bytes = match fs::read(&repo_file.path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == ErrorKind::NotFound => {
            return Ok(json_text(&json!({ "file": file, "exists": false })));
        }
        Err(error) => return Err(format!("Could not read {file}: {error}")),
    };
    let history = load_trust_history(&store.state_file(), &repo_file.trust_key);
    let trust: Trust = history.trust_of(&hash_repo_file(&bytes));
    let loaded = check::load(&store, Some(repo_path)).map_err(Failure::into_message)?;
    let error = loaded.files.last().and_then(|report| report.error.clone());
    let content = String::from_utf8_lossy(&bytes);
    let review = loaded
        .set
        .repo_review(&content, history.latest_trusted.as_deref());
    Ok(json_text(&json!({
        "file": file,
        "exists": true,
        "trust": trust,
        "error": error,
        "actions": review.as_ref().map(|review| &review.actions),
        "diffSinceTrusted": review.as_ref().and_then(|review| review.diff.as_ref()),
    })))
}

pub fn open_repo(args: OpenArgs) -> Answer {
    open::run(Path::new(&args.path)).map_err(Failure::into_message)?;
    Ok(json_text(&json!({ "opened": args.path })))
}

/// The `review_actions` prompt's text (spec §31.2).
pub fn review_prompt(args: &ReviewPromptArgs) -> String {
    let which = match args
        .ids
        .as_deref()
        .map(str::trim)
        .filter(|ids| !ids.is_empty())
    {
        Some(ids) => format!("the actions {ids}"),
        None => "every action".to_owned(),
    };
    let gather = match args.repo.as_deref() {
        Some(repo) => format!(
            "Call list_actions with repo \"{repo}\" and review_repo_file with repo \"{repo}\" \
             to gather {which}, with their full commands."
        ),
        None => format!("Call list_actions to gather {which}, with their full commands."),
    };
    format!(
        "Review my Citadelle actions. {gather} Call describe_schema for the places and the \
         variables each place fills.\n\n\
         For each command, advise on:\n\
         - bugs: quoting (values are already quoted, so quotes around ${{…}} are wrong), and a \
         variable that is wrong or can never be filled in the action's places;\n\
         - destructive effects (lost work, rewritten history, force pushes, deleted files);\n\
         - a missing `confirm` on a destructive action;\n\
         - a label or description that doesn't match what the command does.\n\n\
         Give the advice here in the chat, action by action. Don't change any action unless I \
         ask."
    )
}
