//! Runs in the window (spec §9): one at a time per tab's repo
//! (`docs/spec/tabs.md`), their output sent to the
//! frontend as it comes, their end with what the toast and Run log need.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

use citadelle_core::{
    Action, Context, InputValue, Output, Refusal, Selection, fill_inputs, resolve,
};
use citadelle_git::run::{self, Canceller, OutputLine, RunOutcome, RunSpec, SignInHint};
use citadelle_git::{OperationStep, Repo};
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tempfile::TempPath;

const OUTPUT_EVENT: &str = "run-output";
const ENDED_EVENT: &str = "run-ended";
/// Output lines are sent in batches, at most this often.
const BATCH: Duration = Duration::from_millis(50);
/// The failure toast shows the last 3 lines of stderr (spec §9.3).
const STDERR_TAIL: usize = 3;

#[cfg(test)]
mod tests;

/// An action as a place shows it for the current selection.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlacedAction {
    #[serde(flatten)]
    pub action: Action,
    /// The resolved command, when it can run for the selection.
    pub resolved: Option<String>,
    /// Why it can't (spec §6.5), apart from another run going.
    pub greyed: Option<String>,
    /// Its latest config change came over MCP: the first click shows the
    /// confirm dialog (spec §32.2).
    pub unreviewed: bool,
    /// A hash of the action and the config changes behind its unreviewed
    /// mark; a run is refused when it differs from the one the window showed.
    pub fingerprint: String,
}

/// Marks the actions whose id is in `unreviewed` (spec §32.2).
pub fn mark_unreviewed(actions: &mut [PlacedAction], unreviewed: &BTreeSet<String>) {
    for placed in actions {
        placed.unreviewed = unreviewed.contains(&placed.action.id);
    }
}

/// What the window asks of a run of an action.
pub struct RunRequest {
    pub run_id: u32,
    pub selection: Selection,
    pub values: InputValues,
    /// The command the confirm or input dialog showed; the run is refused
    /// when the action now resolves to another.
    pub expected_command: String,
}

/// The greyed-out reason of an untrusted or ignored repo file's action (spec §6.5).
pub const NOT_TRUSTED: &str = "Not trusted, review repo file";

/// What the window shows when run admission refuses the action `id`.
pub fn refusal_message(refusal: Refusal, id: &str) -> String {
    match refusal {
        Refusal::Unknown => format!("No action \"{id}\" in this place"),
        Refusal::NotTrusted => NOT_TRUSTED.to_owned(),
        Refusal::Disabled => "This action is disabled.".to_owned(),
        Refusal::AiOff => "AI actions are off.".to_owned(),
        Refusal::Changed => "The action changed. Reopen it and try again.".to_owned(),
        Refusal::NeedsConfirm => {
            "This action requires confirmation. Reopen it and try again.".to_owned()
        }
    }
}

/// What the input dialog gave, by input name (spec §6.4).
pub type InputValues = BTreeMap<String, InputValue>;

/// `action`'s command for `selection` on `repo`, its inputs filled from
/// `values` (defaults for the rest), or why it can't run (spec §6.5).
pub fn resolve_action(
    action: &Action,
    repo: &Repo,
    head: Option<&str>,
    selection: &Selection,
    values: &InputValues,
) -> Result<String, String> {
    let inputs = fill_inputs(&action.inputs, values);
    resolve(
        &action.command,
        action.multi,
        &Context {
            repo: &repo.root,
            head,
            selection,
            inputs: &inputs,
        },
    )
    .map_err(|greyed| greyed.to_string())
}

/// Read-only detail is available for every effective action, regardless of
/// visibility or trust. It resolves text only and cannot start a process.
pub fn inspect(action: Action, repo: Option<&Repo>, selection: &Selection) -> PlacedAction {
    let result = repo
        .ok_or_else(|| "No repo is open".to_owned())
        .and_then(|repo| {
            let head = repo.head().ok().flatten();
            resolve_action(
                &action,
                repo,
                head.as_deref(),
                selection,
                &InputValues::new(),
            )
        });
    let (resolved, greyed) = match result {
        Ok(command) => (Some(command), None),
        Err(reason) => (None, Some(reason)),
    };
    PlacedAction {
        action,
        resolved,
        greyed,
        unreviewed: false,
        fingerprint: String::new(),
    }
}

/// A place's actions with their resolved command (inputs at their
/// defaults) or greyed-out reason.
pub fn placed(
    actions: Vec<Action>,
    repo: Option<&Repo>,
    selection: &Selection,
) -> Vec<PlacedAction> {
    let head = repo.and_then(|repo| repo.head().ok().flatten());
    actions
        .into_iter()
        .map(|action| {
            let result = match repo {
                _ if action.untrusted => Err(NOT_TRUSTED.to_owned()),
                Some(repo) => resolve_action(
                    &action,
                    repo,
                    head.as_deref(),
                    selection,
                    &InputValues::new(),
                ),
                None => Err("No repo is open".to_owned()),
            };
            let (resolved, greyed) = match result {
                Ok(command) => (Some(command), None),
                Err(reason) => (None, Some(reason)),
            };
            PlacedAction {
                action,
                resolved,
                greyed,
                unreviewed: false,
                fingerprint: String::new(),
            }
        })
        .collect()
}

/// What the frontend records when a run starts.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunStarted {
    pub command: String,
    pub repo: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RunOutput {
    run_id: u32,
    lines: Vec<OutputLine>,
}

/// How a run ended, with what its toast and Run log entry show.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RunEnded {
    run_id: u32,
    outcome: RunOutcome,
    duration_ms: u64,
    stderr_tail: Vec<String>,
    hint: Option<SignInHint>,
    /// After a cancel: `index.lock` was left and none of the app's own git
    /// calls is running, so Remove lock is offered (spec §9.2).
    index_lock_left: bool,
    /// An `output = "message"` action's stdout, for the commit box (spec §17.3).
    message: Option<String>,
}

struct Active {
    label: String,
    canceller: Canceller,
}

/// The run going in each repo, by working tree root: one at a time per tab
/// (spec §9.2, `docs/spec/tabs.md`).
#[derive(Clone, Default)]
pub struct Runs(Arc<Mutex<BTreeMap<String, Active>>>);

impl Runs {
    /// Starts `action` on `repo` for `selection`, its inputs filled from
    /// `values`, as run `run_id`.
    pub fn start(
        &self,
        app: &AppHandle,
        action: &Action,
        repo: Repo,
        request: &RunRequest,
    ) -> Result<RunStarted, String> {
        let active = self.0.lock().unwrap();
        if let Some(active) = active.get(&repo.root) {
            return Err(format!("{} is running", active.label));
        }
        let head = repo.head().map_err(|error| error.to_string())?;
        let command = resolve_action(
            action,
            &repo,
            head.as_deref(),
            &request.selection,
            &request.values,
        )?;
        if command != request.expected_command {
            return Err(
                "The resolved command changed. Reopen the action and try again.".to_owned(),
            );
        }
        let spec = RunSpec {
            command,
            dir: repo.root.clone().into(),
            timeout: action.timeout.map(Duration::from_secs),
            keep_stdout: action.output == Output::Message,
            detach: action.detach,
        };
        let label = action.label.clone();
        self.launch(active, app, request.run_id, label, spec, repo, None)
    }

    /// Starts Continue, Abort or Skip of the operation in progress as run
    /// `run_id` (spec §24.3): built into the UI, but a run like any other.
    pub fn start_operation(
        &self,
        app: &AppHandle,
        run_id: u32,
        step: OperationStep,
        message: &str,
        repo: Repo,
    ) -> Result<RunStarted, String> {
        let active = self.0.lock().unwrap();
        if let Some(active) = active.get(&repo.root) {
            return Err(format!("{} is running", active.label));
        }
        let operation = repo
            .operation_run(step, message)
            .map_err(|error| error.to_string())?;
        let spec = RunSpec {
            command: operation.command,
            dir: repo.root.clone().into(),
            timeout: None,
            keep_stdout: false,
            detach: false,
        };
        let keep = operation.message_file;
        self.launch(active, app, run_id, operation.label, spec, repo, keep)
    }

    /// Runs `spec`, holding `repo`'s run slot from `active` on; `keep` lives
    /// until the run ends.
    #[allow(clippy::too_many_arguments)]
    fn launch(
        &self,
        mut active: MutexGuard<'_, BTreeMap<String, Active>>,
        app: &AppHandle,
        run_id: u32,
        label: String,
        spec: RunSpec,
        repo: Repo,
        keep: Option<TempPath>,
    ) -> Result<RunStarted, String> {
        let command = spec.command.clone();
        let (sender, lines) = mpsc::channel::<OutputLine>();
        let handle = run::start(spec, move |line| {
            let _ = sender.send(line);
        })
        .map_err(|error| error.to_string())?;
        active.insert(
            repo.root.clone(),
            Active {
                label,
                canceller: handle.canceller(),
            },
        );
        drop(active);

        // Batches the output to the frontend until the runner drops its sender.
        let forward = {
            let app = app.clone();
            thread::spawn(move || {
                let mut batch = Vec::new();
                loop {
                    match lines.recv_timeout(BATCH) {
                        Ok(line) => {
                            batch.push(line);
                            continue;
                        }
                        Err(RecvTimeoutError::Timeout) => {}
                        Err(RecvTimeoutError::Disconnected) => break,
                    }
                    send(&app, run_id, &mut batch);
                }
                send(&app, run_id, &mut batch);
            })
        };

        let started = RunStarted {
            command,
            repo: repo.root.clone(),
        };
        let runs = self.clone();
        let app = app.clone();
        thread::spawn(move || {
            let end = handle.wait();
            drop(keep);
            let _ = forward.join();
            let failed = !end.outcome.succeeded() && end.outcome != RunOutcome::Cancelled;
            let hint = failed
                .then(|| run::sign_in_hint(&end.stderr.join("\n"), repo.remote_url().as_deref()))
                .flatten();
            let index_lock_left = end.outcome == RunOutcome::Cancelled
                && !citadelle_git::process::own_git_running()
                && repo.index_lock_left().unwrap_or(false);
            let tail = end.stderr.len().saturating_sub(STDERR_TAIL);
            runs.0.lock().unwrap().remove(&repo.root);
            let _ = app.emit(
                ENDED_EVENT,
                RunEnded {
                    run_id,
                    outcome: end.outcome,
                    duration_ms: end.duration.as_millis() as u64,
                    stderr_tail: end.stderr[tail..].to_vec(),
                    hint,
                    index_lock_left,
                    message: end.stdout,
                },
            );
        });
        Ok(started)
    }

    /// Kills the run going in the repo at `root`, if any; it ends as cancelled.
    pub fn cancel(&self, root: &str) {
        if let Some(active) = self.0.lock().unwrap().get(root) {
            active.canceller.cancel();
        }
    }
}

fn send(app: &AppHandle, run_id: u32, batch: &mut Vec<OutputLine>) {
    if !batch.is_empty() {
        let lines = std::mem::take(batch);
        let _ = app.emit(OUTPUT_EVENT, RunOutput { run_id, lines });
    }
}
