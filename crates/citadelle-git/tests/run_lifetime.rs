//! What a run owns (spec §4, Lifetime; §9): every program its command starts
//! is stopped when the run ends, unless the action is detached, whose
//! command is started and left alone.

mod support;

use std::path::Path;
use std::process::Stdio;
use std::time::{Duration, Instant};

use citadelle_git::process::{self, Process};
use citadelle_git::run::{self, RunOutcome, RunSpec};
use support::TestRepo;

/// `path` as `sh` writes it: forward slashes.
fn sh_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

fn spec(repo: &TestRepo, command: String, detach: bool) -> RunSpec {
    RunSpec {
        command,
        dir: repo.path().to_owned(),
        timeout: None,
        keep_stdout: false,
        detach,
    }
}

/// Waits up to `limit` for `path` to exist.
fn appears(path: &Path, limit: Duration) -> bool {
    let deadline = Instant::now() + limit;
    while Instant::now() < deadline {
        if path.exists() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    false
}

#[test]
fn a_program_a_run_leaves_going_is_stopped_once_its_command_exits() {
    let repo = TestRepo::new();
    let survived = repo.path().join("survived");
    let command = format!("(sleep 2; touch '{}') & echo left", sh_path(&survived));
    let started = Instant::now();

    let end = run::start(spec(&repo, command, false), |_| {})
        .unwrap()
        .wait();

    assert_eq!(end.outcome, RunOutcome::Exited { code: 0 });
    // The program held the run's stdout: the run didn't wait for it.
    assert!(
        started.elapsed() < Duration::from_secs(2),
        "took {:?}",
        started.elapsed()
    );
    assert!(
        !appears(&survived, Duration::from_secs(5)),
        "a program the run started outlived it"
    );
}

#[test]
fn a_detached_run_ends_once_its_command_starts_and_leaves_it_going() {
    let repo = TestRepo::new();
    let finished = repo.path().join("finished");
    let command = format!("sleep 2; touch '{}'", sh_path(&finished));
    let started = Instant::now();

    let end = run::start(spec(&repo, command, true), |_| {})
        .unwrap()
        .wait();

    assert_eq!(end.outcome, RunOutcome::Started);
    assert!(end.outcome.succeeded());
    assert!(
        started.elapsed() < Duration::from_secs(2),
        "took {:?}",
        started.elapsed()
    );
    assert_eq!(end.stdout, None);
    assert!(end.stderr.is_empty());
    assert!(
        appears(&finished, Duration::from_secs(10)),
        "the detached command was stopped"
    );
}

#[test]
fn a_detached_run_shows_no_output() {
    let repo = TestRepo::new();
    let command = "echo out; echo err >&2".to_owned();

    // A line would panic the runner, and the run would end as exit -1.
    let end = run::start(spec(&repo, command, true), |_| {
        panic!("a detached run sent an output line")
    })
    .unwrap()
    .wait();

    assert_eq!(end.outcome, RunOutcome::Started);
}

#[test]
fn waiting_for_output_does_not_wait_for_programs_left_holding_the_pipes() {
    let repo = TestRepo::new();
    let mut command = process::command(process::sh().unwrap(), repo.path());
    command
        .args(["-c", "sleep 30 & echo hello"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let started = Instant::now();

    let output = Process::spawn(&mut command)
        .unwrap()
        .wait_with_output()
        .unwrap();

    assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), "hello");
    assert!(
        started.elapsed() < Duration::from_secs(10),
        "took {:?}",
        started.elapsed()
    );
}
