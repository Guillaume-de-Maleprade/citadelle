//! The command line on PATH (spec §28.3): the folder holding `citadelle.exe`
//! on the user PATH, and the optional `cit` alias next to it. Where the PATH
//! lives (the registry) is the `UserPath` given; this module only decides what
//! to write.

use std::io;
use std::path::{Path, PathBuf};

use serde::Serialize;

/// The user PATH as one `;`-separated value.
pub trait UserPath {
    /// The current value, `None` when there is none.
    fn read(&self) -> io::Result<Option<String>>;
    /// Replaces the value.
    fn write(&mut self, value: &str) -> io::Result<()>;
}

/// The Command line section of Settings: the folder holding `citadelle.exe`
/// and whether it is on the user PATH.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandLineState {
    pub folder: String,
    pub on_path: bool,
    /// Whether `cit.cmd` is there.
    pub alias: bool,
}

/// The `cit` alias: a `.cmd` file running the real binary, never a copy.
const ALIAS_FILE: &str = "cit.cmd";
const ALIAS_SCRIPT: &str = "@\"%~dp0citadelle.exe\" %*\r\n";

/// The command line's folder and the user PATH it goes on.
pub struct CommandLine<P> {
    folder: PathBuf,
    path: P,
}

impl<P: UserPath> CommandLine<P> {
    pub fn new(folder: &Path, path: P) -> CommandLine<P> {
        CommandLine {
            folder: folder.to_owned(),
            path,
        }
    }

    /// Adds the folder at the end of the user PATH, unless it is already on
    /// it; writes nothing then.
    pub fn add_to_path(&mut self) -> io::Result<()> {
        let current = self.path.read()?.unwrap_or_default();
        if entries(&current).any(|entry| self.is_folder(entry)) {
            return Ok(());
        }
        let folder = self.folder.to_string_lossy();
        let kept = current.trim_end_matches(';');
        if kept.is_empty() {
            self.path.write(&folder)
        } else {
            self.path.write(&format!("{kept};{folder}"))
        }
    }

    /// Removes every entry naming the folder, keeping the others in order;
    /// writes nothing when there is none.
    pub fn remove_from_path(&mut self) -> io::Result<()> {
        let Some(current) = self.path.read()? else {
            return Ok(());
        };
        let entries: Vec<&str> = current.split(';').collect();
        if !entries.iter().any(|entry| self.is_folder(entry)) {
            return Ok(());
        }
        let kept: Vec<&str> = entries
            .into_iter()
            .filter(|entry| !self.is_folder(entry))
            .collect();
        self.path.write(&kept.join(";"))
    }

    /// What Settings shows.
    pub fn state(&self) -> io::Result<CommandLineState> {
        let current = self.path.read()?.unwrap_or_default();
        Ok(CommandLineState {
            folder: self.folder.to_string_lossy().into_owned(),
            on_path: entries(&current).any(|entry| self.is_folder(entry)),
            alias: self.alias_file().is_file(),
        })
    }

    /// Writes `cit.cmd` next to `citadelle.exe` (`on`) or deletes it.
    pub fn set_alias(&self, on: bool) -> io::Result<()> {
        let file = self.alias_file();
        if on {
            std::fs::write(file, ALIAS_SCRIPT)
        } else {
            match std::fs::remove_file(file) {
                Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
                done => done,
            }
        }
    }

    fn alias_file(&self) -> PathBuf {
        self.folder.join(ALIAS_FILE)
    }

    /// Whether a PATH entry names the folder: Windows paths ignore case, the
    /// slash kind and a trailing separator.
    fn is_folder(&self, entry: &str) -> bool {
        same_folder(entry, &self.folder.to_string_lossy())
    }
}

fn entries(path: &str) -> impl Iterator<Item = &str> {
    path.split(';').filter(|entry| !entry.trim().is_empty())
}

fn same_folder(a: &str, b: &str) -> bool {
    let normal = |path: &str| {
        path.trim()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_lowercase()
    };
    normal(a) == normal(b)
}
