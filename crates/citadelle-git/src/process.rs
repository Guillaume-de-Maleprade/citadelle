//! The shared process setup (spec §4): every process the app starts, its own
//! git calls and every action run, is built here and runs in its own Job Object.

#[cfg(windows)]
mod job;

use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStderr, ChildStdout, Command, ExitStatus, Output, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use crate::GitError;

/// What `GIT_SSH_COMMAND` is set to when the user has no SSH command of their own.
pub const BATCH_SSH_COMMAND: &str = "ssh -o BatchMode=yes";

/// Immutable app launch context. Without an app window (the console binary),
/// GCM has no parent. Each child receives this through its own environment.
#[derive(Debug, Clone, Copy, Default)]
pub struct LaunchContext {
    pub parent_hwnd: Option<usize>,
}

static LAUNCH_CONTEXT: OnceLock<LaunchContext> = OnceLock::new();

/// Called once in Tauri setup, before the frontend can start processes.
pub fn set_launch_context(context: LaunchContext) -> Result<(), LaunchContext> {
    LAUNCH_CONTEXT.set(context)
}

/// `program` with the shared setup, run in `dir`: no window, no stdin, no
/// prompts. Used for action runs; the app's own git calls use [`git`].
pub fn command(program: impl AsRef<OsStr>, dir: &Path) -> Command {
    LAUNCH_CONTEXT
        .get()
        .copied()
        .unwrap_or_default()
        .command(program, dir)
}

impl LaunchContext {
    pub fn command(self, program: impl AsRef<OsStr>, dir: &Path) -> Command {
        let mut command = self.base(program, dir);
        if let Some(ssh) = ssh_command(
            std::env::var_os("GIT_SSH_COMMAND").is_some(),
            self.user_sets_core_ssh_command(dir),
        ) {
            command.env("GIT_SSH_COMMAND", ssh);
        }
        command
    }

    /// The app's own git call: like [`LaunchContext::command`], but the
    /// `core.sshCommand` lookup is the folder's [cached one](remember_ssh_lookup),
    /// so a read starts one process, not two.
    pub fn git(self, dir: &Path) -> Command {
        let mut command = self.base("git", dir);
        command.env("GIT_EDITOR", "true");
        if let Some(ssh) = ssh_command(
            std::env::var_os("GIT_SSH_COMMAND").is_some(),
            self.cached_core_ssh_command(dir),
        ) {
            command.env("GIT_SSH_COMMAND", ssh);
        }
        command
    }

    /// [`LaunchContext::user_sets_core_ssh_command`] for `dir`, looked up once
    /// per folder: callers that ask at the same time wait on one lookup.
    fn cached_core_ssh_command(self, dir: &Path) -> bool {
        let cell = SSH_LOOKUPS
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .entry(dir.to_path_buf())
            .or_default()
            .clone();
        *cell.get_or_init(|| self.user_sets_core_ssh_command(dir))
    }
}

/// The `core.sshCommand` lookups of the app's own git calls, by folder. Each
/// costs a git process (tens of milliseconds on Windows), so it is kept;
/// opening a repo looks it up again ([`remember_ssh_lookup`]).
static SSH_LOOKUPS: Mutex<BTreeMap<PathBuf, Arc<OnceLock<bool>>>> = Mutex::new(BTreeMap::new());

/// Whether git config, as seen from `dir`, sets `core.sshCommand`: a fresh
/// lookup, for [`remember_ssh_lookup`].
pub fn lookup_ssh(dir: &Path) -> bool {
    LaunchContext::current().user_sets_core_ssh_command(dir)
}

/// Keeps `sets_ssh_command` (from [`lookup_ssh`]) as the lookup for `dir`,
/// in place of any older one: the app's own git calls in `dir` use it.
pub fn remember_ssh_lookup(dir: &Path, sets_ssh_command: bool) {
    SSH_LOOKUPS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .insert(
            dir.to_path_buf(),
            Arc::new(OnceLock::from(sets_ssh_command)),
        );
}

/// A `git` command for the app's own calls: the shared setup plus `GIT_EDITOR=true`.
pub fn git(dir: &Path) -> Command {
    LaunchContext::current().git(dir)
}

/// A `git` command that never reaches a remote (`rev-parse`): the shared
/// setup without the SSH choice, so it needs no `core.sshCommand` lookup.
pub(crate) fn local_git(dir: &Path) -> Command {
    let mut command = LaunchContext::current().base("git", dir);
    command.env("GIT_EDITOR", "true");
    command
}

impl LaunchContext {
    /// The context set at launch, or the default one (the console binary).
    fn current() -> LaunchContext {
        LAUNCH_CONTEXT.get().copied().unwrap_or_default()
    }
}

/// The `sh` action runs go through (spec §9.1): on Windows, the `sh.exe`
/// shipped with the `git` on PATH (`<git root>\usr\bin\sh.exe` or
/// `<git root>\bin\sh.exe`), found once; elsewhere, `sh` from PATH.
pub fn sh() -> Result<PathBuf, GitError> {
    static SH: OnceLock<Result<PathBuf, String>> = OnceLock::new();
    SH.get_or_init(find_sh).clone().map_err(GitError::Failed)
}

#[cfg(windows)]
fn find_sh() -> Result<PathBuf, String> {
    let exec_path = run(git(&std::env::temp_dir()).arg("--exec-path"))
        .map_err(|error| format!("Could not find Git for Windows' sh.exe: {error}"))?;
    // <git root>/mingw64/libexec/git-core: look up from it for the git root.
    let exec_path = PathBuf::from(String::from_utf8_lossy(&exec_path).trim());
    exec_path
        .ancestors()
        .flat_map(|root| [root.join("usr/bin/sh.exe"), root.join("bin/sh.exe")])
        .find(|path| path.is_file())
        .ok_or_else(|| {
            format!(
                "Could not find Git for Windows' sh.exe near {}",
                exec_path.display()
            )
        })
}

#[cfg(not(windows))]
fn find_sh() -> Result<PathBuf, String> {
    Ok(PathBuf::from("sh"))
}

/// The setup without the SSH choice (which itself needs a git call).
impl LaunchContext {
    fn base(self, program: impl AsRef<OsStr>, dir: &Path) -> Command {
        let mut command = Command::new(program);
        command
            .current_dir(dir)
            .stdin(Stdio::null())
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("MSYS_NO_PATHCONV", "1");
        if let Some(hwnd) = self.parent_hwnd {
            command.env("GCM_MODAL_PARENTHWND", hwnd.to_string());
        } else {
            command.env_remove("GCM_MODAL_PARENTHWND");
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(job::CREATE_NO_WINDOW);
        }
        command
    }

    /// Whether git config, as seen from `dir`, sets `core.sshCommand`.
    fn user_sets_core_ssh_command(self, dir: &Path) -> bool {
        let mut lookup = self.base("git", dir);
        lookup.args(["config", "--get", "core.sshCommand"]);
        output(&mut lookup).is_ok_and(|output| output.status.success())
    }
}

/// The `GIT_SSH_COMMAND` to set, if any: SSH must never prompt, but a user's
/// own SSH command (from the environment or `core.sshCommand`) wins.
fn ssh_command(env_sets_it: bool, config_sets_it: bool) -> Option<&'static str> {
    (!env_sets_it && !config_sets_it).then_some(BATCH_SSH_COMMAND)
}

/// A started process inside its own Job Object with kill-on-close (on Linux
/// and macOS, its own process group): killing it, dropping it, or waiting for
/// it with [`Process::wait_with_output`] ends the process and every process
/// it started.
pub struct Process {
    child: Child,
    #[cfg(windows)]
    job: job::Job,
    /// The tree was killed after the process exited: nothing is left to kill,
    /// so `Drop` sends no signal to a process group id that may be reused.
    #[cfg(not(windows))]
    ended: bool,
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
            // Its own process group, so a kill reaches the whole tree.
            use std::os::unix::process::CommandExt;
            command.process_group(0);
            Ok(Process {
                child: command.spawn()?,
                ended: false,
            })
        }
    }

    /// Takes the piped stdout and stderr, to read them as they come.
    pub fn take_pipes(&mut self) -> (Option<ChildStdout>, Option<ChildStderr>) {
        (self.child.stdout.take(), self.child.stderr.take())
    }

    /// Kills the process and every process it started.
    pub fn kill(&mut self) -> io::Result<()> {
        self.kill_tree()?;
        self.child.wait()?;
        #[cfg(not(windows))]
        {
            self.ended = true;
        }
        Ok(())
    }

    /// Kills every process of the tree still going, without waiting.
    fn kill_tree(&mut self) -> io::Result<()> {
        #[cfg(windows)]
        return self.job.terminate();
        #[cfg(not(windows))]
        {
            // The group outlives its leader while any member is left, and its
            // id isn't reused while it exists.
            let group = -(self.child.id() as libc::pid_t);
            // SAFETY: a plain signal to a process group this process created.
            if unsafe { libc::kill(group, libc::SIGKILL) } == 0 {
                return Ok(());
            }
            let error = io::Error::last_os_error();
            if error.raw_os_error() == Some(libc::ESRCH) {
                // Nothing left in the group: the leader may still be unreaped.
                return self.child.kill();
            }
            Err(error)
        }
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
        self.kill_tree()?;
        #[cfg(not(windows))]
        {
            self.ended = true;
        }
        Ok(Output {
            status,
            stdout: join(stdout)?,
            stderr: join(stderr)?,
        })
    }
}

#[cfg(not(windows))]
impl Drop for Process {
    /// Windows ends the tree when the job handle closes; here, the group is killed.
    fn drop(&mut self) {
        if !self.ended {
            let _ = self.kill_tree();
        }
    }
}

/// Starts `command` outside any Job Object or process group a run kills, its
/// stdio thrown away, and leaves it going: nothing tracks or stops it (a
/// detached action, spec §9.1). Returns once it has started. On Windows it
/// breaks away from a job Citadelle itself sits in, where that job allows it.
pub fn spawn_detached(command: &mut Command) -> io::Result<()> {
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(job::CREATE_NO_WINDOW | job::CREATE_BREAKAWAY_FROM_JOB);
        let child = match command.spawn() {
            // The job Citadelle sits in refuses breakaway: start it inside.
            Err(error) if error.raw_os_error() == Some(job::ERROR_ACCESS_DENIED) => {
                command.creation_flags(job::CREATE_NO_WINDOW);
                command.spawn()?
            }
            other => other?,
        };
        drop(child);
        Ok(())
    }
    #[cfg(not(windows))]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
        let mut child = command.spawn()?;
        // Reaped when it exits, so it never lingers as a zombie.
        std::thread::spawn(move || child.wait());
        Ok(())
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
/// Used for the app's own git calls, which are counted while they run.
pub(crate) fn output(command: &mut Command) -> io::Result<Output> {
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    OWN_CALLS.fetch_add(1, Ordering::SeqCst);
    let output = Process::spawn(command).and_then(Process::wait_with_output);
    OWN_CALLS.fetch_sub(1, Ordering::SeqCst);
    output
}

/// How many of the app's own git calls are running right now.
static OWN_CALLS: AtomicUsize = AtomicUsize::new(0);

/// Whether one of the app's own git calls is running: a leftover
/// `index.lock` is only offered for removal when none is (spec §9.2).
pub fn own_git_running() -> bool {
    OWN_CALLS.load(Ordering::SeqCst) > 0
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

    #[test]
    fn the_app_git_calls_follow_the_remembered_lookup() {
        if std::env::var_os("GIT_SSH_COMMAND").is_some() {
            return;
        }
        let ssh_env = |dir: &Path| {
            git(dir)
                .get_envs()
                .find(|(key, _)| *key == "GIT_SSH_COMMAND")
                .and_then(|(_, value)| value.map(|v| v.to_owned()))
        };
        let dir = Path::new("Z:/no/such/repo");
        remember_ssh_lookup(dir, true);
        assert_eq!(ssh_env(dir), None);
        remember_ssh_lookup(dir, false);
        assert_eq!(ssh_env(dir), Some(BATCH_SSH_COMMAND.into()));
    }
}
