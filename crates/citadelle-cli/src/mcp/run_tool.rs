//! The `run_action` MCP tool (spec §31.1): an action resolved for the values
//! the agent passes and run like the window runs it, its output returned.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use citadelle_core::{
    Action, Caller, Candidate, ConfigStore, Confirm, Context, InputValue, Refusal, Selection,
    admit, fill_inputs, resolve,
};
use citadelle_git::Repo;
use citadelle_git::run::{self, OutputLine, RunSpec, Stream};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Value, json};

use super::Answer;
use crate::Failure;
use crate::check;
use crate::shared::json_text;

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

/// What the agent reads when `action`, which resolves to `command`, may not
/// run: the reason and what to call next.
fn refused(refusal: Refusal, action: &Action, command: &str) -> String {
    let id = &action.id;
    match refusal {
        Refusal::Unknown => format!("No action \"{id}\""),
        Refusal::NotTrusted => format!(
            "action \"{id}\" comes from a repo file the user hasn't trusted, so it doesn't run. \
             Call review_repo_file to see it; the user trusts it in the Citadelle window. \
             dry_run: true still shows the command."
        ),
        Refusal::Disabled => format!(
            "action \"{id}\" is a disabled action, so it doesn't run. Once the user agrees, \
             set enabled: true with update_action. dry_run: true still shows the command."
        ),
        Refusal::AiOff => {
            format!("action \"{id}\" is an AI action and AI actions are off in the user's settings")
        }
        Refusal::Changed => format!("action \"{id}\" changed. Call run_action again."),
        Refusal::NeedsConfirm => {
            let note = match &action.confirm {
                Some(Confirm::Message(text)) => format!("\nConfirm message: {text}"),
                Some(Confirm::Yes) | None => String::new(),
            };
            format!(
                "action \"{id}\" asks for confirmation. Show the user this command and, once they \
                 agree, call run_action again with confirmed: true.\nCommand: {command}{note}"
            )
        }
    }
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
    let candidate = Candidate::Saved {
        id,
        caller: Caller::Agent,
        expected_fingerprint: None,
    };
    let action = admit(&loaded.set, &[], candidate, args.confirmed)
        .map_err(|refusal| refused(refusal, &action, &command))?
        .action;

    let lines = Arc::new(Mutex::new(Vec::<OutputLine>::new()));
    let sink = Arc::clone(&lines);
    let handle = run::start(
        RunSpec {
            command: command.clone(),
            dir: repo.root.clone().into(),
            timeout: action.timeout.map(Duration::from_secs),
            keep_stdout: false,
            detach: action.detach,
        },
        move |line| sink.lock().expect("the lines lock").push(line),
    )
    .map_err(|error| error.to_string())?;
    let end = handle.wait();
    if end.outcome == run::RunOutcome::Started {
        // A detached action: its output is thrown away.
        return Ok(json_text(
            &json!({ "command": command, "outcome": end.outcome }),
        ));
    }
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
