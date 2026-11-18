//! The Command line section of Settings (spec §28.3): the folder holding
//! `citadelle.exe` on the user PATH (`HKCU\Environment\Path`, no admin) and
//! the optional `cit` alias next to it. `CommandLine` decides what to write;
//! the `UserPath` it is given is where the PATH lives (the registry).
//!
//! In debug builds (the dev build smoke checks run, spec §10.2),
//! `CITADELLE_FAKE_USER_PATH` names a text file that stands in for the
//! registry value, so a smoke check never touches the real user PATH. Release
//! builds ignore it.

use std::io;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::blocking;

/// The user PATH as one `;`-separated value.
trait UserPath {
    /// The current value, `None` when there is none.
    fn read(&self) -> io::Result<Option<String>>;
    /// Replaces the value.
    fn write(&mut self, value: &str) -> io::Result<()>;
}

/// What the Command line section of Settings shows: the folder holding
/// `citadelle.exe` and whether it is on the user PATH.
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
struct CommandLine<P> {
    folder: PathBuf,
    path: P,
}

impl<P: UserPath> CommandLine<P> {
    fn new(folder: &Path, path: P) -> CommandLine<P> {
        CommandLine {
            folder: folder.to_owned(),
            path,
        }
    }

    /// Adds the folder at the end of the user PATH, unless it is already on
    /// it; writes nothing then.
    fn add_to_path(&mut self) -> io::Result<()> {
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
    fn remove_from_path(&mut self) -> io::Result<()> {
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
    fn state(&self) -> io::Result<CommandLineState> {
        let current = self.path.read()?.unwrap_or_default();
        Ok(CommandLineState {
            folder: self.folder.to_string_lossy().into_owned(),
            on_path: entries(&current).any(|entry| self.is_folder(entry)),
            alias: self.alias_file().is_file(),
        })
    }

    /// Writes `cit.cmd` next to `citadelle.exe` (`on`) or deletes it.
    fn set_alias(&self, on: bool) -> io::Result<()> {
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

/// The environment variable naming the stand-in file (debug builds only).
#[cfg(debug_assertions)]
const FAKE_PATH_VAR: &str = "CITADELLE_FAKE_USER_PATH";

/// Where the user PATH is stored.
enum PathStore {
    Registry,
    /// The smoke checks' stand-in file.
    #[cfg(debug_assertions)]
    File(PathBuf),
}

impl PathStore {
    fn current() -> PathStore {
        #[cfg(debug_assertions)]
        if let Some(file) = std::env::var_os(FAKE_PATH_VAR).filter(|file| !file.is_empty()) {
            return PathStore::File(file.into());
        }
        PathStore::Registry
    }
}

impl UserPath for PathStore {
    fn read(&self) -> io::Result<Option<String>> {
        match self {
            PathStore::Registry => registry::read(),
            #[cfg(debug_assertions)]
            PathStore::File(file) => match std::fs::read_to_string(file) {
                Ok(text) => Ok(Some(text)),
                Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
                Err(error) => Err(error),
            },
        }
    }

    fn write(&mut self, value: &str) -> io::Result<()> {
        match self {
            PathStore::Registry => registry::write(value),
            #[cfg(debug_assertions)]
            PathStore::File(file) => std::fs::write(file, value),
        }
    }
}

/// The folder of the running app, where `citadelle.exe` ships too (spec §2).
fn command_line() -> Result<CommandLine<PathStore>, String> {
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let folder = exe
        .parent()
        .ok_or_else(|| "Could not find the app's folder".to_owned())?;
    Ok(CommandLine::new(folder, PathStore::current()))
}

fn state_after(
    change: impl FnOnce(&mut CommandLine<PathStore>) -> io::Result<()>,
) -> Result<CommandLineState, String> {
    let mut line = command_line()?;
    change(&mut line).map_err(|error| error.to_string())?;
    line.state().map_err(|error| error.to_string())
}

/// What Settings shows.
#[tauri::command]
pub async fn command_line_state() -> Result<CommandLineState, String> {
    blocking(|| state_after(|_| Ok(()))).await
}

/// Add to PATH (`on`) or Remove from PATH.
#[tauri::command]
pub async fn set_on_path(on: bool) -> Result<CommandLineState, String> {
    blocking(move || {
        state_after(|line| {
            if on {
                line.add_to_path()
            } else {
                line.remove_from_path()
            }
        })
    })
    .await
}

/// Also add `cit`: writes or deletes `cit.cmd`.
#[tauri::command]
pub async fn set_cit_alias(on: bool) -> Result<CommandLineState, String> {
    blocking(move || state_after(|line| line.set_alias(on))).await
}

#[cfg(test)]
mod tests;

#[cfg(windows)]
mod registry {
    use std::io;

    use winreg::RegKey;
    use winreg::RegValue;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, RegType};

    const KEY: &str = "Environment";
    const VALUE: &str = "Path";

    fn key(flags: u32) -> io::Result<RegKey> {
        RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(KEY, flags)
    }

    pub fn read() -> io::Result<Option<String>> {
        match key(KEY_READ)?.get_raw_value(VALUE) {
            Ok(value) => Ok(Some(text(&value.bytes))),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }

    /// Writes the value, keeping its type (`REG_EXPAND_SZ` unless it was a
    /// plain string, so `%USERPROFILE%` entries still expand), then tells
    /// open windows; only terminals started after see it.
    pub fn write(value: &str) -> io::Result<()> {
        let key = key(KEY_READ | KEY_WRITE)?;
        let vtype = match key.get_raw_value(VALUE) {
            Ok(old) if old.vtype == RegType::REG_SZ => RegType::REG_SZ,
            _ => RegType::REG_EXPAND_SZ,
        };
        let bytes: Vec<u8> = value
            .encode_utf16()
            .chain(std::iter::once(0))
            .flat_map(u16::to_le_bytes)
            .collect();
        key.set_raw_value(
            VALUE,
            &RegValue {
                bytes: bytes.into(),
                vtype,
            },
        )?;
        broadcast();
        Ok(())
    }

    fn text(bytes: &[u8]) -> String {
        let units: Vec<u16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| u16::from_le_bytes(*pair))
            .take_while(|unit| *unit != 0)
            .collect();
        String::from_utf16_lossy(&units)
    }

    /// `WM_SETTINGCHANGE` with "Environment", as the System dialog sends it.
    fn broadcast() {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            HWND_BROADCAST, SMTO_ABORTIFHUNG, SendMessageTimeoutW, WM_SETTINGCHANGE,
        };
        let name: Vec<u16> = "Environment".encode_utf16().chain([0]).collect();
        // SAFETY: `name` is a NUL-terminated UTF-16 string that outlives the
        // call; the result pointer may be null.
        unsafe {
            SendMessageTimeoutW(
                HWND_BROADCAST,
                WM_SETTINGCHANGE,
                0,
                name.as_ptr() as isize,
                SMTO_ABORTIFHUNG,
                5000,
                std::ptr::null_mut(),
            );
        }
    }
}

#[cfg(not(windows))]
mod registry {
    use std::io;

    fn unsupported() -> io::Error {
        io::Error::new(
            io::ErrorKind::Unsupported,
            "The user PATH is a Windows registry value",
        )
    }

    pub fn read() -> io::Result<Option<String>> {
        Err(unsupported())
    }

    pub fn write(_value: &str) -> io::Result<()> {
        Err(unsupported())
    }
}
