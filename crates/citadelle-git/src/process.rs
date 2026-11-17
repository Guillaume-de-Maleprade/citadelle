//! How the app starts git (spec §4). Slice 2 completes this setup (Job Object,
//! SSH and Credential Manager settings); every git call already goes through it.

use std::path::Path;
use std::process::{Command, Stdio};

use crate::GitError;

/// A `git` command with the shared process setup, run in `dir`.
pub(crate) fn git(dir: &Path) -> Command {
    let mut command = Command::new("git");
    command
        .current_dir(dir)
        .stdin(Stdio::null())
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_EDITOR", "true")
        .env("MSYS_NO_PATHCONV", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// Runs the command and returns its stdout, or git's stderr as the error.
pub(crate) fn run(command: &mut Command) -> Result<Vec<u8>, GitError> {
    let output = command.output()?;
    if output.status.success() {
        Ok(output.stdout)
    } else {
        Err(GitError::Failed(
            String::from_utf8_lossy(&output.stderr).trim().to_owned(),
        ))
    }
}
