//! The shared save procedure (spec §5.4): every write to a config file goes
//! through `save`, which locks, edits only the touched key with `toml_edit`,
//! validates as a load would, then writes a temp file and renames it over.

use std::fs::{self, File, OpenOptions};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use toml_edit::{DocumentMut, Item, Table, value};

use crate::builtins;
use crate::error::ConfigError;
use crate::model::{Layer, Theme};
use crate::parse::parse_layer;

const LOCK_WAIT: Duration = Duration::from_secs(2);
const RENAME_WAIT: Duration = Duration::from_secs(1);
const RETRY_EVERY: Duration = Duration::from_millis(50);

#[derive(Debug, thiserror::Error)]
pub enum SaveError {
    #[error("Another Citadelle process is saving {0}")]
    Locked(String),
    /// The edited file would not load; nothing was written.
    #[error("{0}")]
    Invalid(ConfigError),
    #[error("Could not save {file}: {source}")]
    Io { file: String, source: io::Error },
}

/// Sets `[settings] theme` in the user file at `path`.
pub fn save_theme(path: &Path, theme: Theme) -> Result<(), SaveError> {
    save(path, Layer::User, |document| {
        let settings = document
            .entry("settings")
            .or_insert_with(|| Item::Table(Table::new()));
        if let Some(table) = settings.as_table_mut() {
            table["theme"] = value(theme.as_str());
        }
    })
}

/// Sets `[settings] ai_actions` through the same atomic save procedure.
pub fn save_ai_actions(path: &Path, enabled: bool) -> Result<(), SaveError> {
    save(path, Layer::User, |document| {
        let settings = document
            .entry("settings")
            .or_insert_with(|| Item::Table(Table::new()));
        if let Some(table) = settings.as_table_mut() {
            table["ai_actions"] = value(enabled);
        }
    })
}

/// Runs the save procedure on the config file of `layer` at `path`, with
/// `edit` changing the freshly read document.
pub(crate) fn save(
    path: &Path,
    layer: Layer,
    edit: impl FnOnce(&mut DocumentMut),
) -> Result<(), SaveError> {
    let name = path.display().to_string();
    let io_error = |source| SaveError::Io {
        file: name.clone(),
        source,
    };
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).map_err(io_error)?;
    }
    let _lock = Lock::take(path).map_err(|error| match error.kind() {
        ErrorKind::AlreadyExists => SaveError::Locked(name.clone()),
        _ => io_error(error),
    })?;

    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(error) if error.kind() == ErrorKind::NotFound => String::new(),
        Err(error) => return Err(io_error(error)),
    };
    // Refuse a currently broken file, even if replacing this particular key
    // would repair it. The watcher may not yet have reported its disk version.
    parse_layer(&name, &text, layer, &builtins()).map_err(SaveError::Invalid)?;
    let mut document: DocumentMut = text.parse().map_err(|error: toml_edit::TomlError| {
        let offset = error.span().map_or(0, |span| span.start);
        SaveError::Invalid(ConfigError::parse(&name, &text, offset, error.message()))
    })?;
    edit(&mut document);
    let edited = document.to_string();

    // Stage 1 saves only the user file, which sits on the built-in layer.
    // Stage 2's repo file saves will pass the user layer too.
    parse_layer(&name, &edited, layer, &builtins()).map_err(SaveError::Invalid)?;

    write_atomically(path, edited.as_bytes()).map_err(io_error)
}

/// `<file>.lock` next to the target, removed on drop.
struct Lock(PathBuf);

impl Lock {
    fn take(target: &Path) -> io::Result<Self> {
        let mut lock = target.as_os_str().to_owned();
        lock.push(".lock");
        let lock = PathBuf::from(lock);
        let start = Instant::now();
        loop {
            match OpenOptions::new().write(true).create_new(true).open(&lock) {
                Ok(_) => return Ok(Lock(lock)),
                Err(error)
                    if error.kind() == ErrorKind::AlreadyExists && start.elapsed() < LOCK_WAIT =>
                {
                    thread::sleep(RETRY_EVERY);
                }
                Err(error) => return Err(error),
            }
        }
    }
}

impl Drop for Lock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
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
