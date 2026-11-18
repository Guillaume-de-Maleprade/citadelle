//! `citadelle check [repo]` (spec §30): validates the user file and, with a
//! repo, its repo file, then lists the resulting actions. The loading and
//! the action listing are shared with `citadelle actions list` and `get`.

use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use citadelle_core::{
    Action, ConfigError, ConfigErrorKind, ConfigSet, ConfigStore, Layer, RepoFile, Trust,
    hash_repo_file, load_trust_history,
};
use citadelle_git::Repo;
use serde::Serialize;

use crate::{Failure, Outcome};

const REPO_FILE: &str = ".citadelle.toml";

/// One checked file: its name as error text names it, and its error if any.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileReport {
    pub file: String,
    pub kind: Option<ConfigErrorKind>,
    pub error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Report {
    valid: bool,
    files: Vec<FileReport>,
    warnings: Vec<String>,
    actions: Vec<Listed>,
}

/// An effective action with its unreviewed mark (spec §32.2).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Listed {
    #[serde(flatten)]
    pub action: Action,
    pub unreviewed: bool,
}

/// The user file and, with a repo, its repo file, loaded as the window
/// loads them.
pub struct Loaded {
    pub set: ConfigSet,
    pub files: Vec<FileReport>,
}

impl Loaded {
    /// 0 valid, 1 config errors only, 2 any parse error (spec §30).
    pub fn exit_code(&self) -> i32 {
        let kinds = || self.files.iter().filter_map(|file| file.kind);
        if kinds().any(|kind| kind == ConfigErrorKind::Parse) {
            2
        } else if kinds().next().is_some() {
            1
        } else {
            0
        }
    }

    pub fn listed(&self, store: &ConfigStore) -> Vec<Listed> {
        let repo_path = self.files.get(1).map(|file| Path::new(&file.file));
        let unreviewed = store.unreviewed_changes(repo_path);
        self.set
            .actions()
            .into_iter()
            .map(|action| Listed {
                unreviewed: unreviewed.iter().any(|change| change.action == action.id),
                action,
            })
            .collect()
    }
}

/// The repo at `path` and its repo file; a folder that is no repo is a bad
/// argument.
pub fn repo_file(path: &Path) -> Result<RepoFile, Failure> {
    let repo = Repo::open(path).map_err(|error| Failure::BadArgument(error.to_string()))?;
    Ok(RepoFile {
        path: Path::new(&repo.root).join(REPO_FILE),
        trust_key: repo.common_dir,
    })
}

pub fn load(store: &ConfigStore, repo: Option<&Path>) -> Result<Loaded, Failure> {
    let mut set = ConfigSet::new();
    let mut files = Vec::new();

    let user_path = store.user_file();
    let user_name = user_path.display().to_string();
    let text = read(&user_path)?;
    let loaded = set.load_user(&user_name, text.as_deref());
    files.push(report(user_name, loaded));

    if let Some(path) = repo {
        let repo = repo_file(path)?;
        let repo_name = repo.path.display().to_string().replace('\\', "/");
        let bytes = read_bytes(&repo.path)?;
        // The CLI never trusts a repo file (spec §30); it reads the trust
        // the window decided, so untrusted actions show as such.
        let trust = bytes.as_deref().map_or(Trust::Untrusted, |bytes| {
            load_trust_history(&store.state_file(), &repo.trust_key)
                .trust_of(&hash_repo_file(bytes))
        });
        let text = bytes.map(|bytes| String::from_utf8_lossy(&bytes).into_owned());
        let loaded = set.load_repo(&repo_name, text.as_deref(), trust);
        files.push(report(repo_name, loaded));
    }
    Ok(Loaded { set, files })
}

pub fn run(repo: Option<&Path>, json: bool) -> Result<Outcome, Failure> {
    let store = ConfigStore::default();
    let loaded = load(&store, repo)?;
    let code = loaded.exit_code();
    let ai_actions = loaded.set.settings().ai_actions;
    let warnings = loaded.set.warnings();
    let actions = loaded.listed(&store);
    let report = Report {
        valid: code == 0,
        files: loaded.files,
        warnings,
        actions,
    };
    let stdout = if json {
        serde_json::to_string_pretty(&report).expect("the report serializes") + "\n"
    } else {
        let mut out = files_text(&report.files);
        for warning in &report.warnings {
            out.push_str(&format!("warning: {warning}\n"));
        }
        out.push_str("\nActions:\n");
        out.push_str(&actions_text(&report.actions, ai_actions));
        out
    };
    Ok(Outcome { stdout, code })
}

/// One line per file: `ok`, or its error text.
pub fn files_text(files: &[FileReport]) -> String {
    let mut out = String::new();
    for file in files {
        match &file.error {
            None => out.push_str(&format!("{}: ok\n", file.file)),
            Some(error) => out.push_str(&format!("{error}\n")),
        }
    }
    out
}

/// One line per action: id, label, then its layer and marks.
pub fn actions_text(actions: &[Listed], ai_actions: bool) -> String {
    let mut out = String::new();
    let id_width = actions.iter().map(|a| a.action.id.len()).max().unwrap_or(0);
    let label_width = actions
        .iter()
        .map(|a| a.action.label.len())
        .max()
        .unwrap_or(0);
    for listed in actions {
        let action = &listed.action;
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
        if listed.unreviewed {
            marks.push("unreviewed".to_owned());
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

pub fn layer_name(layer: Layer) -> &'static str {
    match layer {
        Layer::BuiltIn => "built-in",
        Layer::User => "user",
        Layer::Repo => "repo",
    }
}

fn report(file: String, loaded: Result<(), ConfigError>) -> FileReport {
    let error = loaded.err();
    FileReport {
        file,
        kind: error.as_ref().map(|error| error.kind),
        error: error.map(|error| error.to_string()),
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
