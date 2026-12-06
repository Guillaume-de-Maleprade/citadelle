use std::path::Path;
use std::process::Command;

use citadelle_git::Repo;
use citadelle_git::watch::RepoChanges;
use tempfile::TempDir;

use super::{Baselines, Gate};

fn git(dir: &Path, args: &[&str]) {
    let status = Command::new("git")
        .current_dir(dir)
        .args([
            "-c",
            "user.name=T",
            "-c",
            "user.email=t@t",
            "-c",
            "core.autocrlf=false",
        ])
        .args(args)
        .output()
        .unwrap();
    assert!(status.status.success(), "git {args:?}: {status:?}");
}

/// A repo with one commit of `a.txt` and `target/` ignored.
fn repo() -> (TempDir, Repo) {
    let dir = TempDir::new().unwrap();
    git(dir.path(), &["init", "-q", "-b", "main"]);
    std::fs::write(dir.path().join("a.txt"), "a\n").unwrap();
    std::fs::write(dir.path().join(".gitignore"), "target/\n").unwrap();
    git(dir.path(), &["add", "-A"]);
    git(dir.path(), &["commit", "-q", "-m", "base"]);
    let repo = Repo::open(dir.path()).unwrap();
    (dir, repo)
}

fn working_tree() -> RepoChanges {
    RepoChanges {
        working_tree: true,
        ..RepoChanges::default()
    }
}

fn refreshed(repo: &Repo) -> Baselines {
    let baselines = Baselines::default();
    baselines.record(repo);
    baselines
}

#[test]
fn touching_a_gitignored_file_emits_nothing() {
    let (dir, repo) = repo();
    let baselines = refreshed(&repo);
    std::fs::create_dir(dir.path().join("target")).unwrap();
    std::fs::write(dir.path().join("target/out.bin"), "built").unwrap();
    assert_eq!(
        baselines.gate(&repo, &working_tree()),
        Gate::Skip("fingerprint unchanged")
    );
}

#[test]
fn rewriting_the_index_with_the_same_content_emits_nothing() {
    let (dir, repo) = repo();
    let baselines = refreshed(&repo);
    let index = dir.path().join(".git/index");
    let bytes = std::fs::read(&index).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    std::fs::write(&index, bytes).unwrap();
    let changes = RepoChanges {
        index: true,
        ..RepoChanges::default()
    };
    assert_eq!(
        baselines.gate(&repo, &changes),
        Gate::Skip("fingerprint unchanged")
    );
}

#[test]
fn editing_a_tracked_file_emits() {
    let (dir, repo) = repo();
    let baselines = refreshed(&repo);
    std::fs::write(dir.path().join("a.txt"), "edited\n").unwrap();
    assert_eq!(
        baselines.gate(&repo, &working_tree()),
        Gate::Emit("fingerprint changed")
    );
}

#[test]
fn moving_a_ref_emits() {
    let (dir, repo) = repo();
    let baselines = refreshed(&repo);
    git(dir.path(), &["branch", "side"]);
    let changes = RepoChanges {
        refs: true,
        ..RepoChanges::default()
    };
    assert_eq!(
        baselines.gate(&repo, &changes),
        Gate::Emit("fingerprint changed")
    );
}

#[test]
fn an_overflow_emits_even_when_nothing_changed() {
    let (_dir, repo) = repo();
    let baselines = refreshed(&repo);
    let changes = RepoChanges {
        overflow: true,
        ..RepoChanges::default()
    };
    assert_eq!(baselines.gate(&repo, &changes), Gate::Emit("overflow"));
}

#[test]
fn a_repo_never_refreshed_emits() {
    let (_dir, repo) = repo();
    assert_eq!(
        Baselines::default().gate(&repo, &working_tree()),
        Gate::Emit("no baseline")
    );
}

#[test]
fn the_baseline_moves_with_each_refresh_not_with_the_watcher() {
    let (dir, repo) = repo();
    let baselines = refreshed(&repo);
    // A run's own change: the watcher emits, and keeps emitting until the
    // window refreshes, so the change is never taken for "nothing changed".
    std::fs::write(dir.path().join("a.txt"), "edited\n").unwrap();
    assert!(!baselines.unchanged(&repo));
    assert_eq!(
        baselines.gate(&repo, &working_tree()),
        Gate::Emit("fingerprint changed")
    );
    assert_eq!(
        baselines.gate(&repo, &working_tree()),
        Gate::Emit("fingerprint changed")
    );
    // The refresh that follows (F5, focus, a run's end) moves the baseline.
    baselines.record(&repo);
    assert!(baselines.unchanged(&repo));
    assert_eq!(
        baselines.gate(&repo, &working_tree()),
        Gate::Skip("fingerprint unchanged")
    );
}

#[test]
fn a_baseline_taken_in_the_background_skips_an_unchanged_repo() {
    let (_dir, repo) = repo();
    let baselines = Baselines::default();
    baselines.record_in_background(repo.clone()).join().unwrap();
    assert_eq!(
        baselines.gate(&repo, &working_tree()),
        Gate::Skip("fingerprint unchanged")
    );
}

#[test]
fn a_change_seen_while_the_baseline_is_taken_drops_it() {
    let (dir, repo) = repo();
    let baselines = refreshed(&repo);
    let taking = baselines.record_in_background(repo.clone());
    // Until the background baseline lands, there is none: every batch emits.
    std::fs::write(dir.path().join("a.txt"), "edited\n").unwrap();
    baselines.changed(&repo.root);
    taking.join().unwrap();
    assert_eq!(
        baselines.gate(&repo, &working_tree()),
        Gate::Emit("no baseline")
    );
}

#[test]
fn a_baseline_taken_meanwhile_wins_over_the_background_one() {
    let (dir, repo) = repo();
    let baselines = Baselines::default();
    let taking = baselines.record_in_background(repo.clone());
    std::fs::write(dir.path().join("a.txt"), "edited\n").unwrap();
    baselines.record(&repo);
    taking.join().unwrap();
    assert_eq!(
        baselines.gate(&repo, &working_tree()),
        Gate::Skip("fingerprint unchanged")
    );
}

#[test]
fn the_first_change_seen_after_a_background_baseline_lands_still_emits() {
    let (dir, repo) = repo();
    let baselines = Baselines::default();
    std::fs::write(dir.path().join("a.txt"), "edited\n").unwrap();
    // The baseline includes the edit; the watcher reports it only now.
    baselines.record_in_background(repo.clone()).join().unwrap();
    baselines.changed(&repo.root);
    assert_eq!(
        baselines.gate(&repo, &working_tree()),
        Gate::Emit("no baseline")
    );
    // A refresh's baseline is kept through later changes, as before.
    baselines.record(&repo);
    baselines.changed(&repo.root);
    assert_eq!(
        baselines.gate(&repo, &working_tree()),
        Gate::Skip("fingerprint unchanged")
    );
}
