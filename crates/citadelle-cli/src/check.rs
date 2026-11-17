//! `citadelle check [repo]` (spec §30): validates the user file and, with a
//! repo, its repo file, then lists the resulting actions.

use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use citadelle_core::{
    Action, ConfigError, ConfigErrorKind, ConfigSet, Layer, Trust, hash_repo_file,
    load_trust_history, user_folder,
};
use citadelle_git::Repo;
use serde::Serialize;

use crate::{Failure, Outcome};

const USER_FILE: &str = "config.toml";
const REPO_FILE: &str = ".citadelle.toml";

/// One checked file: its name as error text names it, and its error if any.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileReport {
    file: String,
    kind: Option<ConfigErrorKind>,
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Report {
    valid: bool,
    files: Vec<FileReport>,
    warnings: Vec<String>,
    actions: Vec<Action>,
}

pub fn run(repo: Option<&Path>, json: bool) -> Result<Outcome, Failure> {
    let mut set = ConfigSet::new();
    let mut files = Vec::new();

    let user_path = user_folder().join(USER_FILE);
    let user_name = user_path.display().to_string();
    let text = read(&user_path)?;
    let loaded = set.load_user(&user_name, text.as_deref());
    files.push(report(user_name, loaded));

    if let Some(path) = repo {
        let repo = Repo::open(path).map_err(|error| Failure::BadArgument(error.to_string()))?;
        let repo_path = Path::new(&repo.root).join(REPO_FILE);
        let repo_name = repo_path.display().to_string().replace('\\', "/");
        let bytes = read_bytes(&repo_path)?;
        // The CLI never trusts a repo file (spec §30); it reads the trust
        // the window decided, so untrusted actions show as such.
        let trust = bytes.as_deref().map_or(Trust::Untrusted, |bytes| {
            load_trust_history(&user_folder().join("state.json"), &repo.common_dir)
                .trust_of(&hash_repo_file(bytes))
        });
        let text = bytes.map(|bytes| String::from_utf8_lossy(&bytes).into_owned());
        let loaded = set.load_repo(&repo_name, text.as_deref(), trust);
        files.push(report(repo_name, loaded));
    }

    let code = exit_code(&files);
    let report = Report {
        valid: code == 0,
        files,
        warnings: set.warnings(),
        actions: set.actions(),
    };
    let stdout = if json {
        serde_json::to_string_pretty(&report).expect("the report serializes") + "\n"
    } else {
        human(&report, set.settings().ai_actions)
    };
    Ok(Outcome { stdout, code })
}

fn report(file: String, loaded: Result<(), ConfigError>) -> FileReport {
    let error = loaded.err();
    FileReport {
        file,
        kind: error.as_ref().map(|error| error.kind),
        error: error.map(|error| error.to_string()),
    }
}

/// 0 valid, 1 config errors only, 2 any parse error (spec §30).
fn exit_code(files: &[FileReport]) -> i32 {
    let kinds = || files.iter().filter_map(|file| file.kind);
    if kinds().any(|kind| kind == ConfigErrorKind::Parse) {
        2
    } else if kinds().next().is_some() {
        1
    } else {
        0
    }
}

fn human(report: &Report, ai_actions: bool) -> String {
    let mut out = String::new();
    for file in &report.files {
        match &file.error {
            None => out.push_str(&format!("{}: ok\n", file.file)),
            Some(error) => out.push_str(&format!("{error}\n")),
        }
    }
    for warning in &report.warnings {
        out.push_str(&format!("warning: {warning}\n"));
    }
    out.push_str("\nActions:\n");
    let id_width = report.actions.iter().map(|a| a.id.len()).max().unwrap_or(0);
    let label_width = report
        .actions
        .iter()
        .map(|a| a.label.len())
        .max()
        .unwrap_or(0);
    for action in &report.actions {
        let mut marks = vec![layer_name(action.layer).to_owned()];
        if let Some(top) = action.overridden_by.last() {
            marks.push(format!("overridden by {}", layer_name(*top)));
        }
        if !action.enabled {
            marks.push("disabled".to_owned());
        }
        if action.untrusted {
            marks.push("untrusted".to_owned());
        }
        if action.ai && !ai_actions {
            marks.push("AI actions are off".to_owned());
        }
        out.push_str(&format!(
            "{:id_width$}  {:label_width$}  {}\n",
            action.id,
            action.label,
            marks.join(", ")
        ));
    }
    out
}

fn layer_name(layer: Layer) -> &'static str {
    match layer {
        Layer::BuiltIn => "built-in",
        Layer::User => "user",
        Layer::Repo => "repo",
    }
}

/// The file's text, `None` when it doesn't exist.
fn read(path: &Path) -> Result<Option<String>, Failure> {
    Ok(read_bytes(path)?.map(|bytes| String::from_utf8_lossy(&bytes).into_owned()))
}

fn read_bytes(path: &Path) -> Result<Option<Vec<u8>>, Failure> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(Failure::Refused(format!(
            "Could not read {}: {error}",
            path.display()
        ))),
    }
}
