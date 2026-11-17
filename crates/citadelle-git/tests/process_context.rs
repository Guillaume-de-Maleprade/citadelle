mod support;

use citadelle_git::process::{self, LaunchContext, Process};
use support::TestRepo;

#[test]
fn every_child_receives_the_apps_credential_window_parent() {
    let repo = TestRepo::new();
    repo.git(&[
        "config",
        "alias.parent",
        "!printf '%s' \"${GCM_MODAL_PARENTHWND-unset}\"",
    ]);
    process::set_launch_context(LaunchContext {
        parent_hwnd: Some(123456),
    })
    .unwrap();
    let mut shell = process::command(process::sh().unwrap(), repo.path());
    shell.args(["-c", "printf '%s' \"${GCM_MODAL_PARENTHWND-unset}\""]);
    let mut git = process::git(repo.path());
    git.arg("parent");
    for command in [&mut shell, &mut git] {
        command.stdout(std::process::Stdio::piped());
        let output = Process::spawn(command).unwrap().wait_with_output().unwrap();
        assert!(output.status.success());
        assert_eq!(String::from_utf8(output.stdout).unwrap(), "123456");
    }
}

#[test]
fn a_console_context_leaves_the_credential_parent_unset() {
    let repo = TestRepo::new();
    let mut shell = LaunchContext::default().command(process::sh().unwrap(), repo.path());
    // Explicit removal also prevents an inherited HWND from another app
    // becoming the console binary's credential parent.
    assert!(
        shell
            .get_envs()
            .any(|(key, value)| key == "GCM_MODAL_PARENTHWND" && value.is_none())
    );
    shell
        .args(["-c", "printf '%s' \"${GCM_MODAL_PARENTHWND-unset}\""])
        .stdout(std::process::Stdio::piped());
    let output = Process::spawn(&mut shell)
        .unwrap()
        .wait_with_output()
        .unwrap();
    assert!(output.status.success());
    assert_eq!(output.stdout, b"unset");
}
