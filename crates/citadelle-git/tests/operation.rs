//! An operation in progress (spec §24) on real repos stopped on a conflict:
//! detection of the five operations, the Conflicted group, Mark resolved,
//! and Continue, Abort and Skip run to their end.

mod support;

use citadelle_git::run::{self, RunOutcome, RunSpec};
use citadelle_git::{OperationKind, OperationStep, Repo, Step};
use support::TestRepo;

/// `main` and `feature` both change line 2 of `f`. On `feature`, three
/// commits: `feat1` (the conflicting one), `feat2` (adds `g`), `feat3`
/// (adds `h`); on `main`, `main1`. Left on `main`.
struct Diverged {
    repo: TestRepo,
    feat1: String,
    main1: String,
}

fn diverged() -> Diverged {
    let repo = TestRepo::new();
    repo.git(&["config", "core.autocrlf", "false"]);
    repo.write("f", "a\nb\nc\n");
    repo.commit_all("base");
    repo.git(&["checkout", "-q", "-b", "feature"]);
    repo.write("f", "a\nFEAT\nc\n");
    let feat1 = repo.commit_all("feat1");
    repo.write("g", "g\n");
    repo.commit_all("feat2");
    repo.write("h", "h\n");
    repo.commit_all("feat3");
    repo.git(&["checkout", "-q", "main"]);
    repo.write("f", "a\nMAIN\nc\n");
    let main1 = repo.commit_all("main1");
    Diverged { repo, feat1, main1 }
}

/// Runs git expecting it to stop (a conflict exits non-zero).
fn git_stops(repo: &TestRepo, args: &[&str]) {
    let output = std::process::Command::new("git")
        .args(args)
        .current_dir(repo.path())
        .env("GIT_EDITOR", "true")
        .output()
        .unwrap();
    assert!(!output.status.success(), "git {args:?} did not stop");
}

fn open(repo: &TestRepo) -> Repo {
    Repo::open(repo.path()).unwrap()
}

fn short(sha: &str) -> String {
    sha[..7].to_owned()
}

/// Runs the step the way the window does: its command through the action
/// runner, to its end. Returns whether it exited 0.
fn run_step(repo: &Repo, step: OperationStep, message: &str) -> bool {
    let operation = repo.operation_run(step, message).unwrap();
    let spec = RunSpec {
        command: operation.command.clone(),
        dir: repo.root.clone().into(),
        timeout: None,
        keep_stdout: false,
        detach: false,
    };
    let end = run::start(spec, |_| {}).unwrap().wait();
    drop(operation);
    end.outcome == RunOutcome::Exited { code: 0 }
}

fn subjects(repo: &TestRepo, count: usize) -> Vec<String> {
    repo.git(&["log", &format!("-{count}"), "--format=%s"])
        .lines()
        .map(str::to_owned)
        .collect()
}

#[test]
fn no_operation_shows_when_nothing_is_in_progress() {
    let fixture = diverged();
    assert_eq!(open(&fixture.repo).operation().unwrap(), None);
}

#[test]
fn a_merge_stopped_on_a_conflict_names_both_branches() {
    let fixture = diverged();
    git_stops(&fixture.repo, &["merge", "feature"]);

    let operation = open(&fixture.repo).operation().unwrap().unwrap();

    assert_eq!(operation.kind, OperationKind::Merge);
    assert_eq!(operation.branch.as_deref(), Some("feature"));
    assert_eq!(operation.onto.as_deref(), Some("main"));
    assert_eq!(operation.step, None);
    assert!(!operation.can_skip);
    // MERGE_MSG without git's `# Conflicts:` block (spec §24.3).
    assert_eq!(operation.message.as_deref(), Some("Merge branch 'feature'"));
}

#[test]
fn a_rebase_stopped_on_a_conflict_gives_its_step_and_stopped_commit() {
    let fixture = diverged();
    fixture.repo.git(&["checkout", "-q", "feature"]);
    git_stops(&fixture.repo, &["rebase", "main"]);

    let operation = open(&fixture.repo).operation().unwrap().unwrap();

    assert_eq!(operation.kind, OperationKind::Rebase);
    assert_eq!(operation.branch.as_deref(), Some("feature"));
    assert_eq!(operation.onto.as_deref(), Some("main"));
    assert_eq!(
        operation.step,
        Some(Step {
            current: 1,
            total: 3
        })
    );
    assert!(operation.can_skip);
    let stopped = operation.stopped_at.unwrap();
    assert_eq!(stopped.sha, short(&fixture.feat1));
    assert_eq!(stopped.subject, "feat1");
    assert_eq!(operation.message.as_deref(), Some("feat1"));
}

#[test]
fn an_apply_backend_rebase_is_a_rebase_too() {
    let fixture = diverged();
    fixture.repo.git(&["checkout", "-q", "feature"]);
    git_stops(&fixture.repo, &["rebase", "--apply", "main"]);

    let operation = open(&fixture.repo).operation().unwrap().unwrap();

    assert_eq!(operation.kind, OperationKind::Rebase);
    assert_eq!(operation.branch.as_deref(), Some("feature"));
    assert_eq!(
        operation.step,
        Some(Step {
            current: 1,
            total: 3
        })
    );
}

#[test]
fn a_single_cherry_pick_names_its_commit_and_cannot_skip() {
    let fixture = diverged();
    git_stops(&fixture.repo, &["cherry-pick", &fixture.feat1]);

    let operation = open(&fixture.repo).operation().unwrap().unwrap();

    assert_eq!(operation.kind, OperationKind::CherryPick);
    assert_eq!(operation.commit, Some(short(&fixture.feat1)));
    assert_eq!(operation.step, None);
    assert!(!operation.can_skip);
    assert_eq!(operation.message.as_deref(), Some("feat1"));
}

#[test]
fn a_cherry_pick_sequence_counts_its_steps_and_can_skip() {
    let fixture = diverged();
    git_stops(
        &fixture.repo,
        &["cherry-pick", "feature~2", "feature~1", "feature"],
    );

    let operation = open(&fixture.repo).operation().unwrap().unwrap();

    assert_eq!(operation.kind, OperationKind::CherryPick);
    assert_eq!(
        operation.step,
        Some(Step {
            current: 1,
            total: 3
        })
    );
    assert!(operation.can_skip);
}

#[test]
fn a_revert_names_the_reverted_commit() {
    let fixture = diverged();
    fixture.repo.write("f", "a\nMAIN2\nc\n");
    fixture.repo.commit_all("main2");
    git_stops(&fixture.repo, &["revert", "--no-edit", &fixture.main1]);

    let operation = open(&fixture.repo).operation().unwrap().unwrap();

    assert_eq!(operation.kind, OperationKind::Revert);
    assert_eq!(operation.commit, Some(short(&fixture.main1)));
    assert_eq!(
        operation
            .message
            .as_deref()
            .map(|m| m.lines().next().unwrap()),
        Some("Revert \"main1\"")
    );
}

#[test]
fn git_am_counts_its_patches_and_has_no_message_to_fill() {
    let fixture = diverged();
    let patch = fixture
        .repo
        .git(&["format-patch", "-1", "--stdout", &fixture.feat1]);
    fixture.repo.write(".git/feat1.patch", &patch);
    git_stops(&fixture.repo, &["am", ".git/feat1.patch"]);

    let operation = open(&fixture.repo).operation().unwrap().unwrap();

    assert_eq!(operation.kind, OperationKind::Am);
    assert_eq!(
        operation.step,
        Some(Step {
            current: 1,
            total: 1
        })
    );
    assert!(!operation.can_skip);
    assert_eq!(operation.message, None);
}

#[test]
fn a_conflicted_file_shows_in_the_conflicted_group_with_its_markers() {
    let fixture = diverged();
    git_stops(&fixture.repo, &["merge", "feature"]);

    let changes = open(&fixture.repo).working_dir_changes().unwrap();

    assert_eq!(changes.conflicted.len(), 1);
    let file = &changes.conflicted[0];
    assert_eq!(file.diff.path, "f");
    assert_eq!(file.conflicts, 1);
    let lines: Vec<&str> = file.diff.hunks[0]
        .lines
        .iter()
        .map(|line| line.text.as_str())
        .collect();
    assert!(lines.contains(&"<<<<<<< HEAD"), "{lines:?}");
    assert!(lines.contains(&"======="), "{lines:?}");
    assert!(lines.contains(&"FEAT"), "{lines:?}");
    assert!(changes.unstaged.iter().all(|f| f.diff.path != "f"));
    assert!(changes.staged.iter().all(|f| f.diff.path != "f"));
}

#[test]
fn a_file_with_its_markers_gone_counts_no_conflicts() {
    let fixture = diverged();
    git_stops(&fixture.repo, &["merge", "feature"]);
    fixture.repo.write("f", "a\nBOTH\nc\n");

    let changes = open(&fixture.repo).working_dir_changes().unwrap();

    assert_eq!(changes.conflicted[0].conflicts, 0);
}

#[test]
fn mark_resolved_is_refused_while_markers_remain() {
    let fixture = diverged();
    git_stops(&fixture.repo, &["merge", "feature"]);
    let repo = open(&fixture.repo);

    let error = repo.mark_resolved("f").unwrap_err().to_string();

    assert_eq!(error, "f still has conflict markers (line 2)");
    assert_eq!(repo.working_dir_changes().unwrap().conflicted.len(), 1);
}

#[test]
fn mark_resolved_stages_a_file_without_markers() {
    let fixture = diverged();
    git_stops(&fixture.repo, &["merge", "feature"]);
    fixture.repo.write("f", "a\nBOTH\nc\n");
    let repo = open(&fixture.repo);

    repo.mark_resolved("f").unwrap();

    let changes = repo.working_dir_changes().unwrap();
    assert!(changes.conflicted.is_empty());
    assert_eq!(changes.staged[0].diff.path, "f");
}

#[test]
fn continue_commits_a_merge_with_the_commit_box_text() {
    let fixture = diverged();
    git_stops(&fixture.repo, &["merge", "feature"]);
    fixture.repo.write("f", "a\nBOTH\nc\n");
    let repo = open(&fixture.repo);
    repo.mark_resolved("f").unwrap();

    assert!(run_step(
        &repo,
        OperationStep::Continue,
        "Merge feature by hand"
    ));

    assert_eq!(repo.operation().unwrap(), None);
    assert_eq!(subjects(&fixture.repo, 1), ["Merge feature by hand"]);
}

#[test]
fn continue_commits_a_rebase_stop_then_carries_on_to_the_end() {
    let fixture = diverged();
    fixture.repo.git(&["checkout", "-q", "feature"]);
    git_stops(&fixture.repo, &["rebase", "main"]);
    fixture.repo.write("f", "a\nBOTH\nc\n");
    let repo = open(&fixture.repo);
    repo.mark_resolved("f").unwrap();

    assert!(run_step(&repo, OperationStep::Continue, "feat1, resolved"));

    assert_eq!(repo.operation().unwrap(), None);
    assert_eq!(
        subjects(&fixture.repo, 5),
        ["feat3", "feat2", "feat1, resolved", "main1", "base"]
    );
    assert_eq!(repo.head().unwrap().as_deref(), Some("feature"));
}

#[test]
fn continue_at_an_edit_stop_keeps_the_commit_message() {
    let fixture = diverged();
    fixture.repo.git(&["checkout", "-q", "feature"]);
    fixture.repo.git(&[
        "-c",
        "sequence.editor=sed -i -e 1s/^pick/edit/",
        "rebase",
        "-i",
        "HEAD~2",
    ]);
    fixture.repo.write("g", "g, edited\n");
    fixture.repo.git(&["add", "g"]);
    let repo = open(&fixture.repo);
    assert_eq!(
        repo.operation().unwrap().map(|op| op.kind),
        Some(OperationKind::Rebase)
    );

    assert!(run_step(&repo, OperationStep::Continue, "not used"));

    assert_eq!(repo.operation().unwrap(), None);
    assert_eq!(subjects(&fixture.repo, 3), ["feat3", "feat2", "feat1"]);
    assert_eq!(fixture.repo.git(&["show", "HEAD~1:g"]), "g, edited\n");
}

#[test]
fn continue_finishes_a_single_cherry_pick() {
    let fixture = diverged();
    git_stops(&fixture.repo, &["cherry-pick", &fixture.feat1]);
    fixture.repo.write("f", "a\nBOTH\nc\n");
    let repo = open(&fixture.repo);
    repo.mark_resolved("f").unwrap();

    assert!(run_step(&repo, OperationStep::Continue, "picked feat1"));

    assert_eq!(repo.operation().unwrap(), None);
    assert_eq!(subjects(&fixture.repo, 2), ["picked feat1", "main1"]);
}

#[test]
fn continue_finishes_git_am() {
    let fixture = diverged();
    let patch = fixture
        .repo
        .git(&["format-patch", "-1", "--stdout", &fixture.feat1]);
    fixture.repo.write(".git/feat1.patch", &patch);
    git_stops(&fixture.repo, &["am", "-3", ".git/feat1.patch"]);
    fixture.repo.write("f", "a\nBOTH\nc\n");
    let repo = open(&fixture.repo);
    repo.mark_resolved("f").unwrap();

    assert!(run_step(&repo, OperationStep::Continue, "not used"));

    assert_eq!(repo.operation().unwrap(), None);
    assert_eq!(subjects(&fixture.repo, 2), ["feat1", "main1"]);
}

#[test]
fn abort_puts_the_branch_back_as_it_was() {
    let fixture = diverged();
    fixture.repo.git(&["checkout", "-q", "feature"]);
    let before = fixture.repo.git(&["rev-parse", "HEAD"]);
    git_stops(&fixture.repo, &["rebase", "main"]);
    let repo = open(&fixture.repo);

    assert!(run_step(&repo, OperationStep::Abort, ""));

    assert_eq!(repo.operation().unwrap(), None);
    assert_eq!(fixture.repo.git(&["rev-parse", "HEAD"]), before);
}

#[test]
fn skip_drops_the_stopped_commit_and_carries_on() {
    let fixture = diverged();
    git_stops(
        &fixture.repo,
        &["cherry-pick", "feature~2", "feature~1", "feature"],
    );
    let repo = open(&fixture.repo);

    assert!(run_step(&repo, OperationStep::Skip, ""));

    assert_eq!(repo.operation().unwrap(), None);
    assert_eq!(subjects(&fixture.repo, 3), ["feat3", "feat2", "main1"]);
}

#[test]
fn a_step_with_no_operation_in_progress_is_refused() {
    let fixture = diverged();
    let error = open(&fixture.repo)
        .operation_run(OperationStep::Continue, "x")
        .err()
        .unwrap();
    assert_eq!(error.to_string(), "No operation is in progress");
}

#[test]
fn custom_size_conflict_markers_still_block_mark_resolved() {
    let fixture = diverged();
    fixture
        .repo
        .write(".gitattributes", "f conflict-marker-size=10\n");
    fixture.repo.commit_all("Use longer conflict markers");
    git_stops(&fixture.repo, &["merge", "feature"]);
    let repo = open(&fixture.repo);

    let changes = repo.working_dir_changes().unwrap();
    assert_eq!(changes.conflicted[0].conflicts, 1);
    let error = repo.mark_resolved("f").unwrap_err().to_string();
    assert_eq!(error, "f still has conflict markers (line 2)");
    assert_eq!(repo.working_dir_changes().unwrap().conflicted.len(), 1);
}

#[test]
fn stage_all_leaves_conflicted_files_for_mark_resolved() {
    let fixture = diverged();
    git_stops(&fixture.repo, &["merge", "feature"]);
    fixture.repo.write("normal", "Ready to stage\n");
    let repo = open(&fixture.repo);

    repo.stage_all().unwrap();

    let changes = repo.working_dir_changes().unwrap();
    assert_eq!(changes.conflicted.len(), 1);
    assert_eq!(changes.conflicted[0].diff.path, "f");
    assert!(changes.staged.iter().any(|file| file.diff.path == "normal"));
    assert!(!changes.staged.iter().any(|file| file.diff.path == "f"));
}

#[test]
fn a_partial_resolution_does_not_report_markers_gone() {
    let fixture = diverged();
    git_stops(&fixture.repo, &["merge", "feature"]);
    fixture
        .repo
        .write("f", "a\nBOTH\n=======\nFEAT\n>>>>>>> feature\nc\n");
    let repo = open(&fixture.repo);

    assert_eq!(
        repo.working_dir_changes().unwrap().conflicted[0].conflicts,
        1
    );
    assert!(repo.mark_resolved("f").is_err());
}
