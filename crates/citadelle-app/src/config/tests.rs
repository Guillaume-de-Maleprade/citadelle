use super::*;
use tauri::Listener;

const CONTENT: &str = "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"echo deploy\"\nplaces = [\"toolbar\"]\n";

#[test]
fn trusted_hashes_survive_restart_and_are_shared_by_worktrees_only_for_matching_bytes() {
    let dir = tempfile::tempdir().unwrap();
    let state_path = dir.path().join("state.json");
    let first = dir.path().join("first");
    let linked = dir.path().join("linked");
    fs::create_dir(&first).unwrap();
    fs::create_dir(&linked).unwrap();
    fs::write(first.join(REPO_FILE), CONTENT).unwrap();
    fs::write(linked.join(REPO_FILE), CONTENT).unwrap();
    let app = tauri::test::mock_app();
    let config = Config::new(state_path.clone());
    config.open_repo(app.handle(), &first, "common-dir");
    let hash = config.review().unwrap().hash;
    config
        .decide_trust(app.handle(), &hash, Trust::Trusted)
        .unwrap();
    assert!(
        !config
            .actions_in(Place::Toolbar)
            .iter()
            .find(|a| a.id == "deploy")
            .unwrap()
            .untrusted
    );
    drop(config);

    let restarted = Config::new(state_path);
    restarted.open_repo(app.handle(), &linked, "common-dir");
    assert_eq!(restarted.view().repo_file.unwrap().trust, Trust::Trusted);
    // A comment alone requires review; a previously trusted branch is instant.
    fs::write(linked.join(REPO_FILE), format!("{CONTENT}# new branch\n")).unwrap();
    restarted.open_repo(app.handle(), &linked, "common-dir");
    assert_eq!(restarted.view().repo_file.unwrap().trust, Trust::Untrusted);
    assert!(restarted.review().unwrap().review.diff.is_some());
    restarted.open_repo(app.handle(), &first, "common-dir");
    assert_eq!(restarted.view().repo_file.unwrap().trust, Trust::Trusted);
    restarted.open_repo(app.handle(), &first, "different-repo");
    assert_eq!(restarted.view().repo_file.unwrap().trust, Trust::Untrusted);
}

#[test]
fn ignoring_is_persisted_and_untrusted_overrides_never_replace_built_ins() {
    let dir = tempfile::tempdir().unwrap();
    let state_path = dir.path().join("state.json");
    let content =
        format!("{CONTENT}\n[[action]]\nid = \"builtin.push\"\ncommand = \"echo replaced\"\n");
    fs::write(dir.path().join(REPO_FILE), content).unwrap();
    let app = tauri::test::mock_app();
    let config = Config::new(state_path.clone());
    config.open_repo(app.handle(), dir.path(), "common-dir");
    let actions = config.actions_in(Place::Toolbar);
    assert_eq!(
        actions
            .iter()
            .find(|a| a.id == "builtin.push")
            .unwrap()
            .command,
        "git push -u origin ${head}"
    );
    let hash = config.review().unwrap().hash;
    config
        .decide_trust(app.handle(), &hash, Trust::Ignored)
        .unwrap();
    drop(config);

    let restarted = Config::new(state_path);
    restarted.open_repo(app.handle(), dir.path(), "common-dir");
    assert_eq!(restarted.view().repo_file.unwrap().trust, Trust::Ignored);
    assert!(
        restarted
            .actions_in(Place::Toolbar)
            .iter()
            .find(|a| a.id == "deploy")
            .unwrap()
            .untrusted
    );
    assert_eq!(
        restarted
            .actions_in(Place::Toolbar)
            .iter()
            .find(|a| a.id == "builtin.push")
            .unwrap()
            .command,
        "git push -u origin ${head}"
    );
}

#[test]
fn a_broken_repo_file_has_an_error_but_no_review_banner() {
    let dir = tempfile::tempdir().unwrap();
    let repo_file = dir.path().join(REPO_FILE);
    fs::write(&repo_file, CONTENT).unwrap();
    let app = tauri::test::mock_app();
    let config = Config::new(dir.path().join("state.json"));
    config.open_repo(app.handle(), dir.path(), "common-dir");
    let (sent, changed) = std::sync::mpsc::channel();
    app.listen_any(CHANGED_EVENT, move |_| {
        let _ = sent.send(());
    });
    fs::write(&repo_file, "broken toml").unwrap();
    changed.recv_timeout(Duration::from_secs(5)).unwrap();

    assert_eq!(config.view().errors.len(), 1);
    assert!(config.view().repo_file.is_none());
    assert!(config.review().is_none());
    // The last good version still contributes greyed actions (§5.5).
    assert!(
        config
            .actions_in(Place::Toolbar)
            .iter()
            .find(|a| a.id == "deploy")
            .unwrap()
            .untrusted
    );
}

#[test]
fn a_failed_trust_save_does_not_approve_content_or_replace_the_diff_base() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(REPO_FILE), CONTENT).unwrap();
    let state_path = dir.path().join("state.json");
    // A directory at the state file path makes the atomic rename fail.
    fs::create_dir(&state_path).unwrap();
    let app = tauri::test::mock_app();
    let config = Config::new(state_path);
    config.open_repo(app.handle(), dir.path(), "common-dir");
    let review = config.review().unwrap();

    assert!(
        config
            .decide_trust(app.handle(), &review.hash, Trust::Trusted)
            .is_err()
    );

    assert_eq!(config.view().repo_file.unwrap().trust, Trust::Untrusted);
    assert_eq!(config.review().unwrap().review.diff, None);
}

#[test]
fn trust_refuses_a_file_changed_on_disk_before_the_watcher_reloads() {
    let dir = tempfile::tempdir().unwrap();
    let repo_file = dir.path().join(REPO_FILE);
    fs::write(&repo_file, CONTENT).unwrap();
    let app = tauri::test::mock_app();
    let config = Config::new(dir.path().join("state.json"));
    config.open_repo(app.handle(), dir.path(), "common-dir");
    let review = config.review().unwrap();
    fs::write(&repo_file, format!("{CONTENT}# changed\n")).unwrap();

    let result = config.decide_trust(app.handle(), &review.hash, Trust::Trusted);

    assert!(result.is_err(), "a stale review must never grant trust");
    assert_eq!(config.view().repo_file.unwrap().trust, Trust::Untrusted);
    assert_eq!(
        load_trust_history(&dir.path().join("state.json"), "common-dir"),
        TrustHistory::default()
    );
}
