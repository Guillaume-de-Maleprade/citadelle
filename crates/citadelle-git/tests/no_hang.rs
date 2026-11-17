//! No-hang tests (spec §10.1, layer 3): Windows only. Nothing the app starts
//! may wait on a console, and killing a process's Job Object kills its whole tree.

#![cfg(windows)]

mod support;

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use citadelle_git::process::{self, Process};
use support::TestRepo;

/// Polls `process` until it exits or `limit` passes; kills it on timeout.
fn exits_within(process: &mut Process, limit: Duration) -> bool {
    let deadline = Instant::now() + limit;
    while Instant::now() < deadline {
        if process.try_wait().unwrap().is_some() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    process.kill().unwrap();
    false
}

/// Writes a `sh` script into `dir` and returns its path with forward slashes.
fn script(dir: &Path, name: &str, body: &str) -> String {
    let path = dir.join(name);
    std::fs::write(&path, body).unwrap();
    path.to_string_lossy().replace('\\', "/")
}

/// Git for Windows' `sh.exe`, found from the `git` on PATH (spec §9.1).
fn git_sh() -> PathBuf {
    let output = process::git(&std::env::temp_dir())
        .arg("--exec-path")
        .output()
        .unwrap();
    // <git root>/mingw64/libexec/git-core
    let exec_path = PathBuf::from(String::from_utf8(output.stdout).unwrap().trim());
    let root = exec_path.ancestors().nth(3).unwrap();
    [root.join("usr/bin/sh.exe"), root.join("bin/sh.exe")]
        .into_iter()
        .find(|path| path.is_file())
        .expect("Git for Windows sh.exe")
}

#[test]
fn an_ssh_command_waiting_on_stdin_fails_at_once() {
    let repo = TestRepo::new();
    // git hands ssh its protocol pipe as stdin, so a prompt (host key,
    // passphrase, password) reads the terminal, as this script does.
    let waits = script(
        repo.path(),
        "waits-on-stdin.sh",
        "read answer < /dev/tty\necho \"read: $answer\" >&2\nexit 1\n",
    );
    let mut command = process::git(repo.path());
    command
        .args(["ls-remote", "ssh://git@example.invalid/repo.git"])
        .env("GIT_SSH_COMMAND", format!("sh '{waits}'"))
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let mut git = Process::spawn(&mut command).unwrap();

    assert!(exits_within(&mut git, Duration::from_secs(5)));
}

#[test]
fn killing_the_job_kills_git_and_its_children() {
    let repo = TestRepo::new();
    let started = repo.path().join("started");
    let survived = repo.path().join("survived");
    let slow = script(
        repo.path(),
        "slow-ssh.sh",
        &format!(
            "touch '{}'\nsleep 4\ntouch '{}'\n",
            started.to_string_lossy().replace('\\', "/"),
            survived.to_string_lossy().replace('\\', "/"),
        ),
    );
    let mut command = process::git(repo.path());
    command
        .args(["ls-remote", "ssh://git@example.invalid/repo.git"])
        .env("GIT_SSH_COMMAND", format!("sh '{slow}'"))
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let mut git = Process::spawn(&mut command).unwrap();

    let deadline = Instant::now() + Duration::from_secs(10);
    while !started.exists() {
        assert!(Instant::now() < deadline, "the ssh script never started");
        std::thread::sleep(Duration::from_millis(50));
    }
    git.kill().unwrap();
    std::thread::sleep(Duration::from_secs(6));

    assert!(!survived.exists(), "a child of git outlived the kill");
}

#[test]
fn sh_passes_arguments_through_unchanged() {
    let repo = TestRepo::new();
    let mut command = process::command(git_sh(), repo.path());
    command.args([
        "-c",
        r#"git rev-parse --sq-quote /c/Users/x "a b" '$HOME' "naïve""#,
    ]);

    let output = Process::spawn(command.stdout(Stdio::piped()))
        .unwrap()
        .wait_with_output()
        .unwrap();

    assert!(output.status.success());
    assert_eq!(
        String::from_utf8(output.stdout).unwrap().trim(),
        r#"'/c/Users/x' 'a b' '$HOME' 'naïve'"#
    );
}

#[test]
fn a_command_reading_the_keyboard_gets_no_input() {
    let repo = TestRepo::new();
    let mut command = process::command(git_sh(), repo.path());
    command
        .args(["-c", "read answer; echo \"[$answer]\""])
        .stdout(Stdio::piped());

    let mut sh = Process::spawn(&mut command).unwrap();
    assert!(exits_within(&mut sh, Duration::from_secs(5)));
}
