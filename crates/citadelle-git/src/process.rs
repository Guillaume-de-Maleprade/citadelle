//! The shared process setup (spec §4): every process the app starts, its own
//! git calls and every action run, is built here and runs in its own Job Object.

#[cfg(windows)]
mod job;

use std::ffi::OsStr;
use std::io;
use std::path::Path;
use std::process::{Child, Command, ExitStatus, Output, Stdio};

use crate::GitError;

/// What `GIT_SSH_COMMAND` is set to when the user has no SSH command of their own.
pub const BATCH_SSH_COMMAND: &str = "ssh -o BatchMode=yes";

/// `program` with the shared setup, run in `dir`: no window, no stdin, no
/// prompts. Used for action runs; the app's own git calls use [`git`].
pub fn command(program: impl AsRef<OsStr>, dir: &Path) -> Command {
    let mut command = base(program, dir);
    if let Some(ssh) = ssh_command(
        std::env::var_os("GIT_SSH_COMMAND").is_some(),
        user_sets_core_ssh_command(dir),
    ) {
        command.env("GIT_SSH_COMMAND", ssh);
    }
    command
}

/// A `git` command for the app's own calls: the shared setup plus `GIT_EDITOR=true`.
pub fn git(dir: &Path) -> Command {
    let mut command = command("git", dir);
    command.env("GIT_EDITOR", "true");
    command
}

/// The setup without the SSH choice (which itself needs a git call).
fn base(program: impl AsRef<OsStr>, dir: &Path) -> Command {
    let mut command = Command::new(program);
    command
        .current_dir(dir)
        .stdin(Stdio::null())
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("MSYS_NO_PATHCONV", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(job::CREATE_NO_WINDOW);
    }
    command
}

/// The `GIT_SSH_COMMAND` to set, if any: SSH must never prompt, but a user's
/// own SSH command (from the environment or `core.sshCommand`) wins.
fn ssh_command(env_sets_it: bool, config_sets_it: bool) -> Option<&'static str> {
    (!env_sets_it && !config_sets_it).then_some(BATCH_SSH_COMMAND)
}

/// Whether git config, as seen from `dir`, sets `core.sshCommand`.
fn user_sets_core_ssh_command(dir: &Path) -> bool {
    let mut lookup = base("git", dir);
    lookup.args(["config", "--get", "core.sshCommand"]);
    output(&mut lookup).is_ok_and(|output| output.status.success())
}

/// A started process inside its own Job Object with kill-on-close: killing it,
/// or dropping it, ends the process and every process it started.
pub struct Process {
    child: Child,
    #[cfg(windows)]
    job: job::Job,
}

impl Process {
    /// Starts `command` inside a new Job Object. On Windows the process starts
    /// suspended and only resumes once it is in the job, so no child escapes.
    pub fn spawn(command: &mut Command) -> io::Result<Process> {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let job = job::Job::new()?;
            command.creation_flags(job::CREATE_NO_WINDOW | job::CREATE_SUSPENDED);
            let mut child = command.spawn()?;
            if let Err(error) = job.adopt(&child) {
                let _ = child.kill();
                let _ = child.wait();
                return Err(error);
            }
            Ok(Process { child, job })
        }
        #[cfg(not(windows))]
        {
            Ok(Process {
                child: command.spawn()?,
            })
        }
    }

    /// Kills the process and every process it started.
    pub fn kill(&mut self) -> io::Result<()> {
        #[cfg(windows)]
        self.job.terminate()?;
        #[cfg(not(windows))]
        self.child.kill()?;
        self.child.wait().map(drop)
    }

    pub fn try_wait(&mut self) -> io::Result<Option<ExitStatus>> {
        self.child.try_wait()
    }

    /// Waits for the process to exit and collects its piped output. Children it
    /// left running are killed once it exits, so they cannot hold its pipes open.
    pub fn wait_with_output(mut self) -> io::Result<Output> {
        let stdout = self.child.stdout.take().map(read_to_end);
        let stderr = self.child.stderr.take().map(read_to_end);
        let status = self.child.wait()?;
        #[cfg(windows)]
        self.job.terminate()?;
        Ok(Output {
            status,
            stdout: join(stdout)?,
            stderr: join(stderr)?,
        })
    }
}

type Reader = std::thread::JoinHandle<io::Result<Vec<u8>>>;

fn read_to_end(mut pipe: impl io::Read + Send + 'static) -> Reader {
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        pipe.read_to_end(&mut bytes).map(|_| bytes)
    })
}

fn join(reader: Option<Reader>) -> io::Result<Vec<u8>> {
    match reader {
        Some(reader) => reader
            .join()
            .map_err(|_| io::Error::other("pipe reader panicked"))?,
        None => Ok(Vec::new()),
    }
}

/// Runs `command` in a Job Object and collects its output.
pub(crate) fn output(command: &mut Command) -> io::Result<Output> {
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    Process::spawn(command)?.wait_with_output()
}

/// Runs the command and returns its stdout, or git's stderr as the error.
pub(crate) fn run(command: &mut Command) -> Result<Vec<u8>, GitError> {
    stdout_or_error(output(command)?)
}

/// Like [`run`], with `input` piped to stdin in place of the null stdin. For
/// data git reads (object ids, patches), never for anything that prompts.
pub(crate) fn run_with_input(command: &mut Command, input: Vec<u8>) -> Result<Vec<u8>, GitError> {
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut process = Process::spawn(command)?;
    let writer = process.child.stdin.take().map(|mut stdin| {
        std::thread::spawn(move || {
            use io::Write;
            // A process that exits early closes the pipe; its status tells why.
            let _ = stdin.write_all(&input);
        })
    });
    let output = process.wait_with_output()?;
    if let Some(writer) = writer {
        let _ = writer.join();
    }
    stdout_or_error(output)
}

fn stdout_or_error(output: Output) -> Result<Vec<u8>, GitError> {
    if output.status.success() {
        Ok(output.stdout)
    } else {
        Err(GitError::Failed(
            String::from_utf8_lossy(&output.stderr).trim().to_owned(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ssh_never_prompts_when_the_user_sets_no_ssh_command() {
        assert_eq!(ssh_command(false, false), Some("ssh -o BatchMode=yes"));
    }

    #[test]
    fn the_users_ssh_command_from_the_environment_wins() {
        assert_eq!(ssh_command(true, false), None);
    }

    #[test]
    fn the_users_core_ssh_command_wins() {
        assert_eq!(ssh_command(false, true), None);
    }
}
