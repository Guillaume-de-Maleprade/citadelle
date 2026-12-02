//! The shared save procedure (spec §5.4): every write to a config file goes
//! through `prepare` then `Prepared::write`, which lock, edit only the
//! touched entry or key with `toml_edit`, validate as a load would, then
//! write a temp file and rename it over.

use std::fs::{self, File};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use toml_edit::{DocumentMut, Item, Table, value};

use crate::builtins;
use crate::error::ConfigError;
use crate::lock::{Lock, RETRY_EVERY};
use crate::model::{Action, GraphGlow, GraphWidth, Layer, Theme, TimeFormat};
use crate::parse::parse_layer;

const RENAME_WAIT: Duration = Duration::from_secs(1);

#[derive(Debug, thiserror::Error)]
pub enum SaveError {
    #[error("Another Citadelle process is saving {0}")]
    Locked(String),
    /// The file, or the file as edited, would not load; nothing was written.
    #[error("{0}")]
    Invalid(ConfigError),
    #[error("Could not save {file}: {source}")]
    Io { file: String, source: io::Error },
}

/// Sets `[settings] theme` in the user file at `path`.
pub fn save_theme(path: &Path, theme: Theme) -> Result<(), SaveError> {
    save_setting(path, "theme", value(theme.as_str()))
}

/// Sets `[settings] ai_actions` through the same atomic save procedure.
pub fn save_ai_actions(path: &Path, enabled: bool) -> Result<(), SaveError> {
    save_setting(path, "ai_actions", value(enabled))
}

/// Sets `[settings] time_format` through the same atomic save procedure.
pub fn save_time_format(path: &Path, format: TimeFormat) -> Result<(), SaveError> {
    save_setting(path, "time_format", value(format.as_str()))
}

/// Sets `[settings] graph` through the same atomic save procedure.
pub fn save_graph(path: &Path, enabled: bool) -> Result<(), SaveError> {
    save_setting(path, "graph", value(enabled))
}

/// Sets `[settings] graph_width` through the same atomic save procedure.
pub fn save_graph_width(path: &Path, width: GraphWidth) -> Result<(), SaveError> {
    save_setting(path, "graph_width", value(width.as_str()))
}

/// Sets `[settings] graph_glow` through the same atomic save procedure.
pub fn save_graph_glow(path: &Path, glow: GraphGlow) -> Result<(), SaveError> {
    save_setting(path, "graph_glow", value(glow.as_str()))
}

/// Sets `[settings] collapse_merges` through the same atomic save procedure.
pub fn save_collapse_merges(path: &Path, enabled: bool) -> Result<(), SaveError> {
    save_setting(path, "collapse_merges", value(enabled))
}

/// Sets `[settings] branch_tree_per_repo` through the same atomic save procedure.
pub fn save_branch_tree_per_repo(path: &Path, enabled: bool) -> Result<(), SaveError> {
    save_setting(path, "branch_tree_per_repo", value(enabled))
}

/// Sets `[settings] group_worktree_tabs` through the same atomic save procedure.
pub fn save_group_worktree_tabs(path: &Path, enabled: bool) -> Result<(), SaveError> {
    save_setting(path, "group_worktree_tabs", value(enabled))
}

fn save_setting(path: &Path, key: &str, new: Item) -> Result<(), SaveError> {
    let prepared = prepare(path, Layer::User, &builtins(), |document| {
        let settings = document
            .entry("settings")
            .or_insert_with(|| Item::Table(Table::new()));
        if let Some(table) = settings.as_table_mut() {
            table[key] = new;
        }
        Ok::<_, SaveError>(())
    })?;
    prepared.write()
}

/// Steps 1 to 3 of the save procedure done: the lock taken, the file read
/// fresh, edited and validated. Nothing is on disk until `write`; the lock is
/// held until this is dropped, so a caller records what it wrote under it.
pub(crate) struct Prepared<T> {
    _lock: Lock,
    path: PathBuf,
    name: String,
    /// The file's text before the edit; empty when it didn't exist.
    pub before: String,
    pub after: String,
    pub value: T,
}

impl<T> Prepared<T> {
    /// Step 4: a temp file in the same folder, renamed over the target.
    pub(crate) fn write(&self) -> Result<(), SaveError> {
        write_atomically(&self.path, self.after.as_bytes()).map_err(|source| SaveError::Io {
            file: self.name.clone(),
            source,
        })
    }
}

/// Locks the config file of `layer` at `path`, reads it fresh and lets `edit`
/// change it, then validates the result against `lower`, the effective
/// actions of the layers below. A file that fails to load now is refused,
/// even if the edit would repair it.
pub(crate) fn prepare<T, E: From<SaveError>>(
    path: &Path,
    layer: Layer,
    lower: &[Action],
    edit: impl FnOnce(&mut DocumentMut) -> Result<T, E>,
) -> Result<Prepared<T>, E> {
    let name = display_name(path, layer);
    let io_error = |source| SaveError::Io {
        file: name.clone(),
        source,
    };
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).map_err(io_error)?;
    }
    let lock = Lock::take(path).map_err(|error| match error.kind() {
        ErrorKind::AlreadyExists => SaveError::Locked(path.display().to_string()),
        _ => io_error(error),
    })?;

    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == ErrorKind::NotFound => String::new(),
        Err(error) => return Err(io_error(error).into()),
    };
    // The watcher may not yet have reported this disk version.
    parse_layer(&name, &text, layer, lower).map_err(SaveError::Invalid)?;
    let mut document: DocumentMut = text.parse().map_err(|error: toml_edit::TomlError| {
        let offset = error.span().map_or(0, |span| span.start);
        SaveError::Invalid(ConfigError::parse(&name, &text, offset, error.message()))
    })?;
    let value = edit(&mut document)?;
    let edited = document.to_string();
    parse_layer(&name, &edited, layer, lower).map_err(SaveError::Invalid)?;

    Ok(Prepared {
        _lock: lock,
        path: path.to_owned(),
        name,
        before: text,
        after: edited,
        value,
    })
}

/// The file as error text names it: the user file as the OS prints it, the
/// repo file with forward slashes, as the app and `citadelle check` name it.
pub(crate) fn display_name(path: &Path, layer: Layer) -> String {
    let name = path.display().to_string();
    match layer {
        Layer::Repo => name.replace('\\', "/"),
        _ => name,
    }
}

/// Writes a temp file in the target's folder, then renames it over the
/// target, retrying while another program holds the target.
fn write_atomically(target: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut temp = target.as_os_str().to_owned();
    temp.push(format!(".{}.tmp", std::process::id()));
    let temp = PathBuf::from(temp);
    let written = File::create(&temp).and_then(|mut file| {
        file.write_all(bytes)?;
        file.sync_all()
    });
    if let Err(error) = written {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    let start = Instant::now();
    loop {
        match fs::rename(&temp, target) {
            Ok(()) => return Ok(()),
            Err(_) if start.elapsed() < RENAME_WAIT => thread::sleep(RETRY_EVERY),
            Err(error) => {
                let _ = fs::remove_file(&temp);
                return Err(error);
            }
        }
    }
}
