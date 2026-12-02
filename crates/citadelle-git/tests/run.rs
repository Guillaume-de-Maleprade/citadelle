//! The action runner on real temporary repos (spec §9, §10.1 layer 2):
//! commands through `sh -c`, their output, exit, timeout and cancel.

mod support;

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use citadelle_core::{Context, Selection, resolve};
use citadelle_git::run::{self, OutputLine, RunEnd, RunOutcome, RunSpec, Stream};
use support::TestRepo;

/// Runs `command` in `repo` to its end, collecting every output line.
fn run_to_end(
    repo: &TestRepo,
    command: &str,
    timeout: Option<Duration>,
) -> (RunEnd, Vec<OutputLine>) {
    let lines = Arc::new(Mutex::new(Vec::new()));
    let sink = lines.clone();
    let spec = RunSpec {
        command: command.to_owned(),
        dir: repo.path().to_owned(),
        timeout,
        keep_stdout: false,
        detach: false,
    };
    let end = run::start(spec, move |line| sink.lock().unwrap().push(line))
        .unwrap()
        .wait();
    let lines = lines.lock().unwrap().clone();
    (end, lines)
}

fn texts(lines: &[OutputLine], stream: Stream) -> Vec<String> {
    lines
        .iter()
        .filter(|line| line.stream == stream)
        .map(|line| line.text.clone())
        .collect()
}

#[test]
fn a_command_runs_in_the_repo_folder_and_streams_its_output() {
    let repo = TestRepo::new();
    repo.commit("first");

    let (end, lines) = run_to_end(&repo, "printf 'one\\ntwo\\n'; git log --format=%s", None);

    assert_eq!(end.outcome, RunOutcome::Exited { code: 0 });
    assert_eq!(texts(&lines, Stream::Stdout), ["one", "two", "first"]);
}

#[test]
fn a_failing_command_gives_its_exit_code_and_stderr() {
    let repo = TestRepo::new();

    let (end, lines) = run_to_end(&repo, "echo working; echo 'it broke' >&2; exit 3", None);

    assert_eq!(end.outcome, RunOutcome::Exited { code: 3 });
    assert_eq!(texts(&lines, Stream::Stderr), ["it broke"]);
    assert_eq!(end.stderr, ["it broke"]);
}

#[test]
fn quoted_values_reach_the_command_unchanged() {
    let repo = TestRepo::new();
    let values = [
        "plain",
        "with space",
        "it's",
        "\"double\"",
        "$HOME and `date`",
        "naïve/日本",
        "-n",
    ];
    let selection = Selection::Commits {
        shas: values.iter().map(|v| v.to_string()).collect(),
    };
    let context = Context {
        repo: "unused",
        head: None,
        selection: &selection,
        inputs: &[],
    };
    let command = resolve("printf '%s\\n' ${shas}", true, &context).unwrap();

    let (end, lines) = run_to_end(&repo, &command, None);

    assert_eq!(end.outcome, RunOutcome::Exited { code: 0 });
    assert_eq!(texts(&lines, Stream::Stdout), values);
}

#[test]
fn a_command_reading_the_keyboard_gets_no_input() {
    let repo = TestRepo::new();

    let (end, lines) = run_to_end(
        &repo,
        "read answer; echo \"[$answer]\"",
        Some(Duration::from_secs(10)),
    );

    assert_eq!(texts(&lines, Stream::Stdout), ["[]"]);
    assert_ne!(end.outcome, RunOutcome::TimedOut { seconds: 10 });
}

#[test]
fn a_run_past_its_timeout_is_killed_and_timed_out() {
    let repo = TestRepo::new();
    let started = Instant::now();

    let (end, _) = run_to_end(
        &repo,
        "echo started; sleep 30; echo finished",
        Some(Duration::from_secs(1)),
    );

    assert_eq!(end.outcome, RunOutcome::TimedOut { seconds: 1 });
    assert!(
        started.elapsed() < Duration::from_secs(10),
        "took {:?}",
        started.elapsed()
    );
}

#[test]
fn cancelling_kills_the_run() {
    let repo = TestRepo::new();
    let spec = RunSpec {
        command: "sleep 30".to_owned(),
        dir: repo.path().to_owned(),
        timeout: None,
        keep_stdout: false,
        detach: false,
    };
    let started = Instant::now();
    let handle = run::start(spec, |_| {}).unwrap();
    let cancel = handle.canceller();
    std::thread::sleep(Duration::from_millis(300));

    cancel.cancel();
    let end = handle.wait();

    assert_eq!(end.outcome, RunOutcome::Cancelled);
    assert!(
        started.elapsed() < Duration::from_secs(10),
        "took {:?}",
        started.elapsed()
    );
}

#[test]
fn a_message_run_keeps_its_stdout_as_text_apart_from_stderr() {
    let repo = TestRepo::new();
    let spec = RunSpec {
        command: "printf '  Subject \r\n\nBody\n'; echo 'progress' >&2".to_owned(),
        dir: repo.path().to_owned(),
        timeout: None,
        keep_stdout: true,
        detach: false,
    };

    let end = run::start(spec, |_| {}).unwrap().wait();

    assert_eq!(end.outcome, RunOutcome::Exited { code: 0 });
    assert_eq!(end.stdout.as_deref(), Some("  Subject \n\nBody"));
}

#[test]
fn a_log_run_keeps_no_stdout() {
    let repo = TestRepo::new();

    let (end, _) = run_to_end(&repo, "echo hello", None);

    assert_eq!(end.stdout, None);
}
