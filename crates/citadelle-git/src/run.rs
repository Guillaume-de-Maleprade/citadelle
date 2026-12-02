//! The action runner (spec §9): a resolved command run by Git for Windows'
//! `sh -c` in the repo folder, with the shared process setup (§4), in its own
//! Job Object so a timeout, a cancel or the command's exit kills the whole
//! process tree. A detached run's command is started and left alone.

mod hint;
mod lines;

use std::collections::VecDeque;
use std::io::Read;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use serde::Serialize;

pub use hint::{SignInHint, SignInKind, sign_in_hint};
use lines::Lines;

use crate::GitError;
use crate::process::{self, Process};

/// How many of the last stderr lines a run keeps for its end (the toast shows
/// 3; sign-in messages come near the end).
const STDERR_KEPT: usize = 200;
/// How often the runner checks for exit, timeout and cancel.
const POLL: Duration = Duration::from_millis(20);
/// How long to wait for the pipes to drain once the process tree is gone.
const DRAIN: Duration = Duration::from_secs(1);

/// What to run.
#[derive(Debug, Clone)]
pub struct RunSpec {
    /// The fully resolved command, as `sh -c` takes it.
    pub command: String,
    /// The repo folder.
    pub dir: PathBuf,
    /// Kill the run after this long; `None`: no limit.
    pub timeout: Option<Duration>,
    /// Keep stdout whole for the end, as an `output = "message"` action
    /// needs it (spec §17.3).
    pub keep_stdout: bool,
    /// A detached action (spec §9.1): start the command outside the run's
    /// Job Object, throw its output away, and end the run once it started.
    /// `timeout` and `keep_stdout` don't apply.
    pub detach: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Stream {
    Stdout,
    Stderr,
}

/// One line of a run's output, as the Run log shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputLine {
    pub stream: Stream,
    pub text: String,
}

/// How a run ended (spec §9.2, §9.3).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum RunOutcome {
    Exited {
        code: i32,
    },
    /// Killed when its `timeout` elapsed: a failure.
    TimedOut {
        seconds: u64,
    },
    Cancelled,
    /// A detached run: its command started and was left going.
    Started,
}

impl RunOutcome {
    pub fn succeeded(self) -> bool {
        matches!(self, RunOutcome::Exited { code: 0 } | RunOutcome::Started)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunEnd {
    pub outcome: RunOutcome,
    pub duration: Duration,
    /// The last stderr lines, oldest first.
    pub stderr: Vec<String>,
    /// Every stdout line, joined with newlines, when the spec asked to keep it.
    pub stdout: Option<String>,
}

/// Stops a run from any thread.
#[derive(Debug, Clone, Default)]
pub struct Canceller(Arc<AtomicBool>);

impl Canceller {
    /// Kills the run's whole process tree; it ends as cancelled.
    pub fn cancel(&self) {
        self.0.store(true, Ordering::SeqCst);
    }
}

/// A started run.
pub struct RunHandle {
    canceller: Canceller,
    thread: JoinHandle<RunEnd>,
}

impl RunHandle {
    pub fn canceller(&self) -> Canceller {
        self.canceller.clone()
    }

    /// Waits for the run to end.
    pub fn wait(self) -> RunEnd {
        self.thread.join().unwrap_or_else(|_| RunEnd {
            outcome: RunOutcome::Exited { code: -1 },
            duration: Duration::ZERO,
            stderr: vec!["The runner stopped unexpectedly".to_owned()],
            stdout: None,
        })
    }
}

enum Event {
    Line(OutputLine),
    Closed,
}

/// Starts `spec` as `sh -c "<command>"`; `on_line` gets every output line,
/// stdout and stderr together, in the order they arrive. A detached run
/// sends none and ends as soon as its command started.
pub fn start(
    spec: RunSpec,
    on_line: impl FnMut(OutputLine) + Send + 'static,
) -> Result<RunHandle, GitError> {
    let mut command = sh_command(&spec)?;
    let started = Instant::now();
    if spec.detach {
        process::spawn_detached(&mut command)?;
        let end = RunEnd {
            outcome: RunOutcome::Started,
            duration: started.elapsed(),
            stderr: Vec::new(),
            stdout: None,
        };
        let thread = thread::spawn(move || end);
        return Ok(RunHandle {
            canceller: Canceller::default(),
            thread,
        });
    }
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = Process::spawn(&mut command)?;
    let canceller = Canceller::default();
    let cancelled = canceller.clone();
    let events = read_pipes(&mut child);
    let thread = thread::spawn(move || supervise(events, child, spec, started, cancelled, on_line));
    Ok(RunHandle { canceller, thread })
}

/// `sh -c "<command>"` in the repo folder, with the shared process setup.
fn sh_command(spec: &RunSpec) -> Result<std::process::Command, GitError> {
    let sh = process::sh()?;
    let mut command = process::command(&sh, &spec.dir);
    // Git for Windows' PATH usually holds only `<git root>\cmd`, so `sh` would
    // miss its own tools (`sleep`, `grep`, `sed`...): put its folder first.
    #[cfg(windows)]
    if let Some(sh_dir) = sh.parent() {
        let path = std::env::var_os("PATH").unwrap_or_default();
        let dirs = std::iter::once(sh_dir.to_owned()).chain(std::env::split_paths(&path));
        if let Ok(path) = std::env::join_paths(dirs) {
            command.env("PATH", path);
        }
    }
    command.arg("-c").arg(&spec.command);
    Ok(command)
}

/// Starts one reader thread per pipe, all sending to one channel.
fn read_pipes(child: &mut Process) -> Receiver<Event> {
    let (sender, receiver) = mpsc::channel();
    let (stdout, stderr) = child.take_pipes();
    if let Some(pipe) = stdout {
        read_lines(pipe, Stream::Stdout, sender.clone());
    }
    if let Some(pipe) = stderr {
        read_lines(pipe, Stream::Stderr, sender);
    }
    receiver
}

fn read_lines(mut pipe: impl Read + Send + 'static, stream: Stream, sender: Sender<Event>) {
    thread::spawn(move || {
        let mut lines = Lines::default();
        let mut buffer = [0; 8192];
        let send = |text: String| {
            sender
                .send(Event::Line(OutputLine { stream, text }))
                .is_ok()
        };
        loop {
            match pipe.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(read) => {
                    if !lines.push(&buffer[..read]).into_iter().all(send) {
                        return;
                    }
                }
            }
        }
        if let Some(text) = lines.finish() {
            send(text);
        }
        let _ = sender.send(Event::Closed);
    });
}

fn supervise(
    events: Receiver<Event>,
    mut child: Process,
    spec: RunSpec,
    started: Instant,
    cancelled: Canceller,
    mut on_line: impl FnMut(OutputLine),
) -> RunEnd {
    let mut stderr = VecDeque::new();
    let mut stdout = spec.keep_stdout.then(Vec::new);
    let mut open_pipes = 2;
    let mut handle = |event: Event, open_pipes: &mut i32| match event {
        Event::Line(line) => {
            if let (Stream::Stdout, Some(kept)) = (line.stream, stdout.as_mut()) {
                kept.push(line.text.clone());
            }
            if line.stream == Stream::Stderr {
                if stderr.len() == STDERR_KEPT {
                    stderr.pop_front();
                }
                stderr.push_back(line.text.clone());
            }
            on_line(line);
        }
        Event::Closed => *open_pipes -= 1,
    };

    let outcome = loop {
        match events.recv_timeout(POLL) {
            Ok(event) => handle(event, &mut open_pipes),
            Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => {}
        }
        if cancelled.0.load(Ordering::SeqCst) {
            let _ = child.kill();
            break RunOutcome::Cancelled;
        }
        if let Some(limit) = spec.timeout
            && started.elapsed() >= limit
        {
            let _ = child.kill();
            break RunOutcome::TimedOut {
                seconds: limit.as_secs(),
            };
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                break RunOutcome::Exited {
                    code: status.code().unwrap_or(-1),
                };
            }
            Ok(None) => {}
            Err(error) => {
                let _ = child.kill();
                handle(
                    Event::Line(OutputLine {
                        stream: Stream::Stderr,
                        text: error.to_string(),
                    }),
                    &mut open_pipes,
                );
                break RunOutcome::Exited { code: -1 };
            }
        }
    };
    // Children the command left running are killed, so they can't hold the
    // pipes open; then the rest of the output is read.
    let _ = child.kill();
    let deadline = Instant::now() + DRAIN;
    while open_pipes > 0 {
        let left = deadline.saturating_duration_since(Instant::now());
        match events.recv_timeout(left) {
            Ok(event) => handle(event, &mut open_pipes),
            Err(_) => break,
        }
    }
    RunEnd {
        outcome,
        duration: started.elapsed(),
        stderr: stderr.into(),
        stdout: stdout.map(|lines| lines.join("\n")),
    }
}
