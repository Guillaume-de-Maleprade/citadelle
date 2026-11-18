//! The Command line section of Settings (spec §28.3): the folder holding
//! `citadelle.exe` on the user PATH (`HKCU\Environment\Path`, no admin) and
//! the `cit` alias. What to write is `citadelle_core::CommandLine`'s; this
//! module is the registry it writes to.
//!
//! `CITADELLE_FAKE_USER_PATH` names a text file that stands in for the
//! registry value, so a smoke check never touches the real user PATH.

use std::io;
use std::path::PathBuf;

use citadelle_core::{CommandLine, CommandLineState, UserPath};

use crate::blocking;

/// The environment variable naming the stand-in file.
const FAKE_PATH_VAR: &str = "CITADELLE_FAKE_USER_PATH";

/// Where the user PATH lives.
enum Target {
    Registry,
    File(PathBuf),
}

impl Target {
    fn current() -> Target {
        match std::env::var_os(FAKE_PATH_VAR) {
            Some(file) if !file.is_empty() => Target::File(file.into()),
            _ => Target::Registry,
        }
    }
}

impl UserPath for Target {
    fn read(&self) -> io::Result<Option<String>> {
        match self {
            Target::Registry => registry::read(),
            Target::File(file) => match std::fs::read_to_string(file) {
                Ok(text) => Ok(Some(text)),
                Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
                Err(error) => Err(error),
            },
        }
    }

    fn write(&mut self, value: &str) -> io::Result<()> {
        match self {
            Target::Registry => registry::write(value),
            Target::File(file) => std::fs::write(file, value),
        }
    }
}

/// The folder of the running app, where `citadelle.exe` ships too (spec §2).
fn command_line() -> Result<CommandLine<Target>, String> {
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let folder = exe
        .parent()
        .ok_or_else(|| "Could not find the app's folder".to_owned())?;
    Ok(CommandLine::new(folder, Target::current()))
}

fn state_after(
    change: impl FnOnce(&mut CommandLine<Target>) -> io::Result<()>,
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
