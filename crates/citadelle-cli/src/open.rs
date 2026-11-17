//! `citadelle [path]` (spec §28.2): starts the app on a repo, detached, and
//! returns at once. A running app gets the path through the single-instance
//! plugin and switches its window to that repo.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crate::{Failure, Outcome};

/// The app binary, shipped in the same folder as `citadelle.exe` (spec §2).
/// Not `Citadelle.exe`: Windows file names ignore case, so it would be the
/// console binary itself.
pub const APP_EXE: &str = if cfg!(windows) {
    "citadelle-app.exe"
} else {
    "citadelle-app"
};

/// What to start: the app next to `cli_exe`, given the absolute `folder`.
#[derive(Debug, PartialEq, Eq)]
pub struct Launch {
    pub app: PathBuf,
    pub folder: PathBuf,
}

/// The launch for `path` (relative to `cwd`). Refused when the folder does
/// not exist; whether it is a repo is the app's to say (spec §11 toast).
pub fn launch(cli_exe: &Path, cwd: &Path, path: &Path) -> Result<Launch, Failure> {
    let folder = cwd.join(path);
    if !folder.is_dir() {
        return Err(Failure::BadArgument(format!(
            "No such folder: {}",
            folder.display()
        )));
    }
    let app = cli_exe
        .parent()
        .map(|dir| dir.join(APP_EXE))
        .ok_or_else(|| Failure::Refused("Could not find the app's folder".to_owned()))?;
    if !app.is_file() {
        return Err(Failure::Refused(format!(
            "Could not find the app: {}",
            app.display()
        )));
    }
    Ok(Launch {
        app,
        folder: normalize(&folder),
    })
}

pub fn run(path: &Path) -> Result<Outcome, Failure> {
    let cli_exe = std::env::current_exe()
        .map_err(|error| Failure::Refused(format!("Could not find citadelle.exe: {error}")))?;
    let cwd = std::env::current_dir()
        .map_err(|error| Failure::Refused(format!("No current folder: {error}")))?;
    let launch = launch(&cli_exe, &cwd, path)?;
    let mut command = Command::new(&launch.app);
    command
        .arg(&launch.folder)
        .current_dir(&launch.folder)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    detach(&mut command);
    command.spawn().map_err(|error| {
        Failure::Refused(format!("Could not start {}: {error}", launch.app.display()))
    })?;
    Ok(Outcome {
        stdout: String::new(),
        code: 0,
    })
}

/// No console and its own process group: closing the terminal or Ctrl+C
/// there never reaches the app.
#[cfg(windows)]
fn detach(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
    command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
}

#[cfg(not(windows))]
fn detach(_command: &mut Command) {}

/// `folder` without `.` and `..` parts, so the app and its recent repos list
/// see a clean path. Never canonicalized: that would give `\\?\` paths.
fn normalize(folder: &Path) -> PathBuf {
    std::path::absolute(folder).unwrap_or_else(|_| folder.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// A folder holding a stand-in `citadelle.exe` and, when asked, the app.
    fn install(with_app: bool) -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let cli = dir.path().join("citadelle.exe");
        fs::write(&cli, "").unwrap();
        if with_app {
            fs::write(dir.path().join(APP_EXE), "").unwrap();
        }
        (dir, cli)
    }

    #[test]
    fn starts_the_app_next_to_the_cli_on_the_absolute_folder() {
        let (install_dir, cli) = install(true);
        let work = tempfile::tempdir().unwrap();
        fs::create_dir(work.path().join("repo")).unwrap();

        let launch = launch(&cli, work.path(), Path::new("repo")).unwrap();

        assert_eq!(launch.app, install_dir.path().join(APP_EXE));
        assert_eq!(launch.folder, work.path().join("repo"));
    }

    #[test]
    fn the_default_dot_is_the_current_folder_without_a_trailing_dot() {
        let (_install, cli) = install(true);
        let work = tempfile::tempdir().unwrap();

        let launch = launch(&cli, work.path(), Path::new(".")).unwrap();

        assert_eq!(launch.folder, work.path());
    }

    #[test]
    fn an_absolute_path_ignores_the_current_folder() {
        let (_install, cli) = install(true);
        let work = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();

        let launch = launch(&cli, work.path(), elsewhere.path()).unwrap();

        assert_eq!(launch.folder, elsewhere.path());
    }

    #[test]
    fn a_missing_folder_is_a_bad_argument() {
        let (_install, cli) = install(true);
        let work = tempfile::tempdir().unwrap();

        let error = launch(&cli, work.path(), Path::new("gone")).unwrap_err();

        assert!(matches!(error, Failure::BadArgument(message) if message.contains("gone")));
    }

    #[test]
    fn a_missing_app_is_refused() {
        let (_install, cli) = install(false);
        let work = tempfile::tempdir().unwrap();

        let error = launch(&cli, work.path(), Path::new(".")).unwrap_err();

        assert!(matches!(error, Failure::Refused(message) if message.contains(APP_EXE)));
    }
}
