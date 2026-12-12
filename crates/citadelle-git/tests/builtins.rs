//! Each built-in action (spec §7) resolved and run for real on a throwaway
//! repo (spec §10.1, layer 2), the way the window runs it: the shipped command,
//! filled from a selection and inputs, through `sh -c` in the repo folder.
//!
//! `wt`, `clip` and `cmd` are Windows programs with effects outside the repo
//! (a window, the clipboard, a default app), and `claude` is an agent. The run puts stand-in scripts
//! first on `PATH` that record what they were given in `.git/`.

mod support;

use std::collections::BTreeMap;
use std::path::Path;
use std::process::Command;

use citadelle_core::{
    Action, Context, Greyed, InputValue, Output, Selection, builtins, fill_inputs, resolve,
};
use citadelle_git::run::{self, RunEnd, RunOutcome, RunSpec};
use support::TestRepo;

fn builtin(id: &str) -> Action {
    builtins()
        .into_iter()
        .find(|action| action.id == format!("builtin.{id}"))
        .unwrap_or_else(|| panic!("no built-in {id}"))
}

/// `builtin.<id>`'s command filled from `selection` and `inputs`, as the
/// window resolves it.
fn resolved(
    repo: &TestRepo,
    id: &str,
    selection: &Selection,
    inputs: &[(&str, &str)],
) -> Result<String, Greyed> {
    let action = builtin(id);
    let given: BTreeMap<String, InputValue> = inputs
        .iter()
        .map(|(name, value)| (name.to_string(), InputValue::Text(value.to_string())))
        .collect();
    let filled = fill_inputs(&action.inputs, &given);
    let head = current_branch(repo);
    let dir = repo.path().to_string_lossy().replace('\\', "/");
    let context = Context {
        repo: &dir,
        head: head.as_deref(),
        selection,
        inputs: &filled,
    };
    resolve(&action.command, action.multi, &context)
}

/// Runs `builtin.<id>` to its end in `repo`.
fn run_builtin(
    repo: &TestRepo,
    id: &str,
    selection: &Selection,
    inputs: &[(&str, &str)],
) -> RunEnd {
    let command = resolved(repo, id, selection, inputs).expect("the action is runnable");
    install_stand_ins(repo.path());
    let spec = RunSpec {
        command: format!("PATH=\"$PWD/.git/fakebin:$PATH\"; {command}"),
        dir: repo.path().to_owned(),
        timeout: Some(std::time::Duration::from_secs(60)),
        keep_stdout: builtin(id).output == Output::Message,
        // Attached even for a detached action, so a stand-in has recorded
        // its arguments by the time the run ends.
        detach: false,
    };
    run::start(spec, |_| {}).unwrap().wait()
}

/// Runs `builtin.<id>` and expects it to succeed.
fn run_ok(repo: &TestRepo, id: &str, selection: &Selection, inputs: &[(&str, &str)]) {
    let end = run_builtin(repo, id, selection, inputs);
    assert_eq!(
        end.outcome,
        RunOutcome::Exited { code: 0 },
        "builtin.{id} failed: {:?}",
        end.stderr
    );
}

fn install_stand_ins(repo: &Path) {
    let bin = repo.join(".git/fakebin");
    std::fs::create_dir_all(&bin).unwrap();
    let record_args = "#!/bin/sh\nfor arg in \"$@\"; do printf '%s\\n' \"$arg\"; done > \"$PWD/.git/{name}.args\"\n";
    for name in ["wt", "cmd"] {
        write_stand_in(&bin.join(name), &record_args.replace("{name}", name));
    }
    write_stand_in(
        &bin.join("clip"),
        "#!/bin/sh\ncat > \"$PWD/.git/clipboard\"\n",
    );
    let claude = record_args.replace("{name}", "claude")
        + "cat > \"$PWD/.git/claude.stdin\"\nprintf 'Add staged.txt\\n\\nWith one line.\\n'\n";
    write_stand_in(&bin.join("claude"), &claude);
}

fn write_stand_in(path: &Path, script: &str) {
    std::fs::write(path, script).unwrap();
    // Git for Windows runs these scripts without a mode bit; Unix sh requires it.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
}

fn recorded(repo: &TestRepo, file: &str) -> String {
    std::fs::read_to_string(repo.path().join(".git").join(file)).unwrap()
}

fn current_branch(repo: &TestRepo) -> Option<String> {
    let output = Command::new("git")
        .args(["symbolic-ref", "--short", "-q", "HEAD"])
        .current_dir(repo.path())
        .output()
        .unwrap();
    output
        .status
        .success()
        .then(|| String::from_utf8(output.stdout).unwrap().trim().to_owned())
}

fn rev(repo: &TestRepo, name: &str) -> String {
    repo.git(&["rev-parse", name]).trim().to_owned()
}

fn has_ref(dir: &Path, name: &str) -> bool {
    Command::new("git")
        .args(["rev-parse", "-q", "--verify", name])
        .current_dir(dir)
        .output()
        .unwrap()
        .status
        .success()
}

fn subjects(repo: &TestRepo, range: &str) -> Vec<String> {
    repo.git(&["log", "--format=%s", range])
        .lines()
        .map(str::to_owned)
        .collect()
}

fn status(repo: &TestRepo) -> String {
    repo.git(&["status", "--porcelain", "-uall"])
}

fn commit(shas: &[&str]) -> Selection {
    Selection::Commits {
        shas: shas.iter().map(|sha| sha.to_string()).collect(),
    }
}

fn branch(name: &str) -> Selection {
    Selection::Branch {
        branch: name.to_owned(),
    }
}

fn file(path: &str) -> Selection {
    Selection::Files {
        files: vec![path.to_owned()],
        sha: None,
    }
}

fn git_in(dir: &Path, args: &[&str]) {
    let output = Command::new("git")
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "git {args:?} failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
}

/// A bare `origin` for `repo`, with `main` pushed and tracked, plus a second
/// clone that stands for someone else pushing.
struct Remote {
    bare: tempfile::TempDir,
    other: tempfile::TempDir,
}

impl Remote {
    fn new(repo: &TestRepo) -> Remote {
        let bare = tempfile::tempdir().unwrap();
        git_in(bare.path(), &["init", "-q", "--bare", "-b", "main"]);
        let url = bare.path().to_string_lossy().into_owned();
        repo.git(&["remote", "add", "origin", &url]);
        repo.git(&["push", "-q", "-u", "origin", "main"]);
        let other = tempfile::tempdir().unwrap();
        git_in(other.path(), &["clone", "-q", &url, "."]);
        for (key, value) in [
            ("user.name", "Other Author"),
            ("user.email", "other@example.com"),
            ("commit.gpgsign", "false"),
        ] {
            git_in(other.path(), &["config", key, value]);
        }
        Remote { bare, other }
    }

    /// Someone else commits on `main` and pushes it.
    fn push_commit_from_other(&self, subject: &str) {
        git_in(
            self.other.path(),
            &["commit", "-q", "--allow-empty", "-m", subject],
        );
        git_in(self.other.path(), &["push", "-q", "origin", "main"]);
    }

    fn rev(&self, name: &str) -> String {
        let output = Command::new("git")
            .args(["rev-parse", name])
            .current_dir(self.bare.path())
            .output()
            .unwrap();
        String::from_utf8(output.stdout).unwrap().trim().to_owned()
    }
}

/// `main` with "base", then `other` branching off with "on other".
fn repo_with_other_branch() -> TestRepo {
    let repo = TestRepo::new();
    repo.write("a.txt", "base\n");
    repo.commit_all("base");
    repo.git(&["switch", "-q", "-c", "other"]);
    repo.write("b.txt", "other\n");
    repo.commit_all("on other");
    repo.git(&["switch", "-q", "main"]);
    repo
}

// Remote actions

#[test]
fn fetch_downloads_new_branches_from_every_remote_and_prunes_gone_ones() {
    let repo = TestRepo::new();
    repo.commit("base");
    let remote = Remote::new(&repo);
    git_in(remote.other.path(), &["push", "-q", "origin", "main:gone"]);
    repo.git(&["fetch", "-q", "origin"]);
    git_in(
        remote.other.path(),
        &["push", "-q", "origin", "--delete", "gone"],
    );
    git_in(
        remote.other.path(),
        &["push", "-q", "origin", "main:feature"],
    );

    run_ok(&repo, "fetch", &Selection::Nothing, &[]);

    assert!(has_ref(repo.path(), "refs/remotes/origin/feature"));
    assert!(!has_ref(repo.path(), "refs/remotes/origin/gone"));
}

#[test]
fn pull_fast_forwards_the_current_branch() {
    let repo = TestRepo::new();
    repo.commit("base");
    let remote = Remote::new(&repo);
    remote.push_commit_from_other("from elsewhere");

    run_ok(&repo, "pull", &Selection::Nothing, &[]);

    assert_eq!(subjects(&repo, "HEAD"), ["from elsewhere", "base"]);
}

#[test]
fn pull_refuses_to_merge_diverged_history() {
    let repo = TestRepo::new();
    repo.commit("base");
    let remote = Remote::new(&repo);
    remote.push_commit_from_other("theirs");
    repo.commit("mine");

    let end = run_builtin(&repo, "pull", &Selection::Nothing, &[]);

    assert!(!end.outcome.succeeded());
    assert_eq!(subjects(&repo, "HEAD"), ["mine", "base"]);
}

#[test]
fn push_sends_the_current_branch_and_makes_it_the_upstream() {
    let repo = TestRepo::new();
    repo.commit("base");
    let remote = Remote::new(&repo);
    repo.git(&["switch", "-q", "-c", "topic"]);
    repo.commit("on topic");

    run_ok(&repo, "push", &Selection::Nothing, &[]);

    assert_eq!(remote.rev("refs/heads/topic"), rev(&repo, "HEAD"));
    assert_eq!(
        repo.git(&["rev-parse", "--abbrev-ref", "topic@{u}"]).trim(),
        "origin/topic"
    );
}

#[test]
fn push_is_greyed_out_on_a_detached_head() {
    let repo = TestRepo::new();
    repo.commit("base");
    repo.git(&["switch", "-q", "--detach", "HEAD"]);

    assert_eq!(
        resolved(&repo, "push", &Selection::Nothing, &[]),
        Err(Greyed::Needs("head".to_owned()))
    );
}

#[test]
fn force_push_overwrites_the_remote_branch() {
    let repo = TestRepo::new();
    repo.commit("base");
    let remote = Remote::new(&repo);
    repo.git(&[
        "commit",
        "-q",
        "--amend",
        "--allow-empty",
        "-m",
        "rewritten",
    ]);

    run_ok(&repo, "force-push", &Selection::Nothing, &[]);

    assert_eq!(remote.rev("refs/heads/main"), rev(&repo, "HEAD"));
}

#[test]
fn force_push_refuses_when_someone_pushed_since_the_last_fetch() {
    let repo = TestRepo::new();
    repo.commit("base");
    let remote = Remote::new(&repo);
    remote.push_commit_from_other("theirs");
    repo.git(&[
        "commit",
        "-q",
        "--amend",
        "--allow-empty",
        "-m",
        "rewritten",
    ]);

    let end = run_builtin(&repo, "force-push", &Selection::Nothing, &[]);

    assert!(!end.outcome.succeeded());
    assert_eq!(remote.rev("refs/heads/main"), remote.rev("HEAD"));
    assert_ne!(remote.rev("refs/heads/main"), rev(&repo, "HEAD"));
}

// Working-directory actions

#[test]
fn stash_puts_all_changes_aside_untracked_files_included() {
    let repo = TestRepo::new();
    repo.write("a.txt", "one\n");
    repo.commit_all("base");
    repo.write("a.txt", "two\n");
    repo.write("new.txt", "new\n");

    run_ok(&repo, "stash", &Selection::Nothing, &[]);

    assert_eq!(status(&repo), "");
    assert_eq!(repo.git(&["stash", "list"]).lines().count(), 1);
}

#[test]
fn stash_pop_brings_back_the_latest_stash_and_drops_it() {
    let repo = TestRepo::new();
    repo.write("a.txt", "one\n");
    repo.commit_all("base");
    repo.write("a.txt", "two\n");
    repo.write("new.txt", "new\n");
    repo.git(&["stash", "push", "-q", "-u"]);

    run_ok(&repo, "stash-pop", &Selection::Nothing, &[]);

    assert_eq!(status(&repo), " M a.txt\n?? new.txt\n");
    assert_eq!(repo.git(&["stash", "list"]), "");
}

#[test]
fn discard_all_throws_away_every_change_and_untracked_file() {
    let repo = TestRepo::new();
    repo.write("a.txt", "one\n");
    repo.commit_all("base");
    repo.write("a.txt", "two\n");
    repo.git(&["add", "a.txt"]);
    repo.write("dir/new.txt", "new\n");

    run_ok(&repo, "discard-all", &Selection::Nothing, &[]);

    assert_eq!(status(&repo), "");
    assert!(!repo.path().join("dir").exists());
}

#[test]
fn amend_adds_the_staged_changes_to_the_last_commit_keeping_its_message() {
    let repo = TestRepo::new();
    repo.write("a.txt", "one\n");
    repo.commit_all("base");
    repo.write("b.txt", "two\n");
    repo.git(&["add", "b.txt"]);

    run_ok(&repo, "amend", &Selection::Nothing, &[]);

    assert_eq!(subjects(&repo, "HEAD"), ["base"]);
    assert_eq!(repo.git(&["show", "HEAD:b.txt"]), "two\n");
    assert_eq!(status(&repo), "");
}

#[test]
fn open_terminal_opens_windows_terminal_in_the_repo_folder() {
    let repo = TestRepo::new();

    run_ok(&repo, "open-terminal", &Selection::Nothing, &[]);

    assert_eq!(recorded(&repo, "wt.args"), "-d\n.\n");
}

#[test]
fn open_folder_opens_the_repo_folder_in_explorer() {
    let repo = TestRepo::new();

    assert_eq!(
        resolved(&repo, "open-folder", &Selection::Nothing, &[]).unwrap(),
        "cmd /c start \"\" ."
    );
    run_ok(&repo, "open-folder", &Selection::Nothing, &[]);

    assert_eq!(recorded(&repo, "cmd.args"), "/c\nstart\n\n.\n");
}

#[test]
fn new_branch_creates_a_branch_from_the_current_commit_and_switches_to_it() {
    let repo = TestRepo::new();
    repo.commit("base");

    run_ok(
        &repo,
        "new-branch",
        &Selection::Nothing,
        &[("name", "feat/x")],
    );

    assert_eq!(current_branch(&repo).as_deref(), Some("feat/x"));
    assert_eq!(rev(&repo, "feat/x"), rev(&repo, "main"));
}

// Branch actions

#[test]
fn switch_branch_checks_out_the_branch() {
    let repo = repo_with_other_branch();

    run_ok(&repo, "switch-branch", &branch("other"), &[]);

    assert_eq!(current_branch(&repo).as_deref(), Some("other"));
}

/// `repo` on `main`, with `topic` pushed and tracked, and someone else's
/// "from elsewhere" pushed on `topic` since.
fn repo_with_topic_behind_its_upstream() -> (TestRepo, Remote) {
    let repo = TestRepo::new();
    repo.commit("base");
    let remote = Remote::new(&repo);
    repo.git(&["switch", "-q", "-c", "topic"]);
    repo.git(&["push", "-q", "-u", "origin", "topic"]);
    repo.git(&["switch", "-q", "main"]);
    git_in(remote.other.path(), &["fetch", "-q", "origin"]);
    git_in(remote.other.path(), &["switch", "-q", "topic"]);
    git_in(
        remote.other.path(),
        &["commit", "-q", "--allow-empty", "-m", "from elsewhere"],
    );
    git_in(remote.other.path(), &["push", "-q", "origin", "topic"]);
    (repo, remote)
}

#[test]
fn switch_pull_checks_out_the_branch_and_fast_forwards_it() {
    let (repo, remote) = repo_with_topic_behind_its_upstream();

    run_ok(&repo, "switch-pull", &branch("topic"), &[]);

    assert_eq!(current_branch(&repo).as_deref(), Some("topic"));
    assert_eq!(rev(&repo, "HEAD"), remote.rev("refs/heads/topic"));
    assert_eq!(subjects(&repo, "HEAD"), ["from elsewhere", "base"]);
}

#[test]
fn switch_pull_switches_but_refuses_to_merge_diverged_history() {
    let (repo, _remote) = repo_with_topic_behind_its_upstream();
    repo.git(&["switch", "-q", "topic"]);
    repo.commit("mine");
    repo.git(&["switch", "-q", "main"]);

    let end = run_builtin(&repo, "switch-pull", &branch("topic"), &[]);

    assert!(!end.outcome.succeeded());
    assert_eq!(current_branch(&repo).as_deref(), Some("topic"));
    assert_eq!(subjects(&repo, "HEAD"), ["mine", "base"]);
}

#[test]
fn merge_branch_merges_the_branch_into_the_current_one() {
    let repo = repo_with_other_branch();

    run_ok(&repo, "merge-branch", &branch("other"), &[]);

    assert_eq!(current_branch(&repo).as_deref(), Some("main"));
    assert_eq!(rev(&repo, "main"), rev(&repo, "other"));
}

#[test]
fn rebase_onto_branch_replays_the_current_commits_on_top_of_the_branch() {
    let repo = repo_with_other_branch();
    repo.write("c.txt", "main\n");
    repo.commit_all("on main");

    run_ok(&repo, "rebase-onto-branch", &branch("other"), &[]);

    assert_eq!(subjects(&repo, "main"), ["on main", "on other", "base"]);
    assert_eq!(rev(&repo, "main~1"), rev(&repo, "other"));
}

#[test]
fn rename_branch_renames_the_branch_right_clicked() {
    let repo = repo_with_other_branch();
    let tip = rev(&repo, "other");

    run_ok(
        &repo,
        "rename-branch",
        &branch("other"),
        &[("name", "renamed")],
    );

    assert!(!has_ref(repo.path(), "refs/heads/other"));
    assert_eq!(rev(&repo, "renamed"), tip);
    assert_eq!(current_branch(&repo).as_deref(), Some("main"));
}

#[test]
fn delete_branch_deletes_a_merged_branch() {
    let repo = repo_with_other_branch();
    repo.git(&["merge", "-q", "other"]);

    run_ok(&repo, "delete-branch", &branch("other"), &[]);

    assert!(!has_ref(repo.path(), "refs/heads/other"));
}

#[test]
fn delete_branch_refuses_an_unmerged_branch() {
    let repo = repo_with_other_branch();

    let end = run_builtin(&repo, "delete-branch", &branch("other"), &[]);

    assert!(!end.outcome.succeeded());
    assert!(has_ref(repo.path(), "refs/heads/other"));
}

#[test]
fn force_delete_branch_deletes_an_unmerged_branch() {
    let repo = repo_with_other_branch();

    run_ok(&repo, "force-delete-branch", &branch("other"), &[]);

    assert!(!has_ref(repo.path(), "refs/heads/other"));
}

// Commit actions

#[test]
fn branch_here_creates_a_branch_at_the_commit_and_switches_to_it() {
    let repo = TestRepo::new();
    let first = repo.commit_all("first");
    repo.commit_all("second");

    run_ok(&repo, "branch-here", &commit(&[&first]), &[("name", "fix")]);

    assert_eq!(current_branch(&repo).as_deref(), Some("fix"));
    assert_eq!(rev(&repo, "HEAD"), first);
}

#[test]
fn checkout_commit_checks_out_the_commit_without_a_branch() {
    let repo = TestRepo::new();
    let first = repo.commit_all("first");
    repo.commit_all("second");

    run_ok(&repo, "checkout-commit", &commit(&[&first]), &[]);

    assert_eq!(current_branch(&repo), None);
    assert_eq!(rev(&repo, "HEAD"), first);
}

#[test]
fn cherry_pick_applies_the_selected_commits_oldest_first() {
    let repo = TestRepo::new();
    repo.write("a.txt", "base\n");
    repo.commit_all("base");
    repo.git(&["switch", "-q", "-c", "other"]);
    repo.write("a.txt", "one\n");
    let one = repo.commit_all("one");
    repo.write("a.txt", "two\n");
    let two = repo.commit_all("two");
    repo.git(&["switch", "-q", "main"]);

    run_ok(&repo, "cherry-pick", &commit(&[&one, &two]), &[]);

    assert_eq!(subjects(&repo, "main"), ["two", "one", "base"]);
    assert_eq!(repo.git(&["show", "main:a.txt"]), "two\n");
}

#[test]
fn revert_adds_a_commit_that_undoes_the_commit() {
    let repo = TestRepo::new();
    repo.write("a.txt", "one\n");
    repo.commit_all("base");
    repo.write("a.txt", "two\n");
    let change = repo.commit_all("change");

    run_ok(&repo, "revert", &commit(&[&change]), &[]);

    assert_eq!(
        subjects(&repo, "HEAD"),
        ["Revert \"change\"", "change", "base"]
    );
    assert_eq!(repo.git(&["show", "HEAD:a.txt"]), "one\n");
}

#[test]
fn reset_to_moves_the_branch_and_keeps_changes_unstaged_by_default() {
    let repo = TestRepo::new();
    repo.write("a.txt", "one\n");
    let base = repo.commit_all("base");
    repo.write("a.txt", "two\n");
    repo.commit_all("change");

    run_ok(&repo, "reset-to", &commit(&[&base]), &[]);

    assert_eq!(rev(&repo, "main"), base);
    assert_eq!(status(&repo), " M a.txt\n");
}

#[test]
fn reset_to_soft_keeps_changes_staged() {
    let repo = TestRepo::new();
    repo.write("a.txt", "one\n");
    let base = repo.commit_all("base");
    repo.write("a.txt", "two\n");
    repo.commit_all("change");

    run_ok(&repo, "reset-to", &commit(&[&base]), &[("mode", "soft")]);

    assert_eq!(rev(&repo, "main"), base);
    assert_eq!(status(&repo), "M  a.txt\n");
}

#[test]
fn reset_to_hard_throws_away_uncommitted_changes() {
    let repo = TestRepo::new();
    repo.write("a.txt", "one\n");
    let base = repo.commit_all("base");
    repo.write("a.txt", "two\n");
    repo.commit_all("change");
    repo.write("a.txt", "three\n");

    run_ok(&repo, "reset-to", &commit(&[&base]), &[("mode", "hard")]);

    assert_eq!(rev(&repo, "main"), base);
    assert_eq!(status(&repo), "");
}

#[test]
fn tag_here_adds_a_lightweight_tag_on_the_commit() {
    let repo = TestRepo::new();
    let first = repo.commit_all("first");
    repo.commit_all("second");

    run_ok(&repo, "tag-here", &commit(&[&first]), &[("name", "v1.0")]);

    assert_eq!(rev(&repo, "refs/tags/v1.0"), first);
    assert_eq!(
        repo.git(&["cat-file", "-t", "refs/tags/v1.0"]).trim(),
        "commit"
    );
}

#[test]
fn copy_sha_copies_the_full_sha_to_the_clipboard() {
    let repo = TestRepo::new();
    let sha = repo.commit_all("first");

    run_ok(&repo, "copy-sha", &commit(&[&sha]), &[]);

    assert_eq!(recorded(&repo, "clipboard"), sha);
}

// File actions

#[test]
fn copy_path_copies_the_file_path_to_the_clipboard() {
    let repo = TestRepo::new();

    run_ok(&repo, "copy-path", &file("dir/it's a file.txt"), &[]);

    assert_eq!(recorded(&repo, "clipboard"), "dir/it's a file.txt");
}

#[test]
fn open_file_opens_the_file_in_its_default_app() {
    let repo = TestRepo::new();

    assert_eq!(
        resolved(&repo, "open-file", &file("dir/my file.txt"), &[]).unwrap(),
        "cmd /c start \"\" 'dir/my file.txt'"
    );
    run_ok(&repo, "open-file", &file("dir/my file.txt"), &[]);

    assert_eq!(
        recorded(&repo, "cmd.args"),
        "/c\nstart\n\ndir/my file.txt\n"
    );
}

// Commit box actions

#[test]
fn draft_pipes_the_staged_diff_to_claude_and_keeps_its_answer_as_the_message() {
    let repo = TestRepo::new();
    repo.commit_all("first");
    repo.write("staged.txt", "a staged line\n");
    repo.git(&["add", "staged.txt"]);
    repo.write("unstaged.txt", "not staged\n");

    let end = run_builtin(&repo, "draft-message", &Selection::Nothing, &[]);

    assert_eq!(
        end.outcome,
        RunOutcome::Exited { code: 0 },
        "{:?}",
        end.stderr
    );
    assert_eq!(
        end.stdout.as_deref(),
        Some("Add staged.txt\n\nWith one line.")
    );
    let piped = recorded(&repo, "claude.stdin");
    assert!(piped.contains("+a staged line"), "{piped}");
    assert!(!piped.contains("not staged"), "{piped}");
    assert_eq!(
        recorded(&repo, "claude.args"),
        concat!(
            "-p\nWrite a git commit message for this staged diff. First line: a summary ",
            "under 72 characters. Then, only if needed, a blank line and a short body. ",
            "Output only the message.\n"
        )
    );
}
