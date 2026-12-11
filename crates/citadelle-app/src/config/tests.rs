use super::*;
use citadelle_core::{SettingsEntry, Theme};
use tauri::Listener;

const CONTENT: &str = "[[action]]\nid = \"deploy\"\nlabel = \"Deploy\"\ncommand = \"echo deploy\"\nplaces = [\"toolbar\"]\n";

/// The toolbar action `id` admitted as the confirm dialog runs it.
fn confirmed_run(config: &Config, id: &str) -> Admitted {
    let action = config.find(Some(Place::Toolbar), id).unwrap();
    let fingerprint = citadelle_core::action_fingerprint(&action, &config.unreviewed_changes());
    let candidate = Candidate::Saved {
        id,
        caller: Caller::Window {
            place: Some(Place::Toolbar),
        },
        expected_fingerprint: Some(&fingerprint),
    };
    config.admit(candidate, true).unwrap()
}

#[test]
fn settings_saves_reload_through_the_watcher_and_ai_off_never_removes_list_entries() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join(USER_FILE);
    fs::write(&path, "# keep\n[[action]]\nid = 'ai'\nlabel = 'AI'\ncommand = 'echo agent'\nai = true\nplaces = ['palette']\nshortcut = 'ctrl+shift+y'\n").unwrap();
    let config = Config::new(dir.path().join("state.json"));
    config.inner.lock().unwrap().user_path = path.clone();
    let app = tauri::test::mock_app();
    config.start(app.handle());
    assert!(config.view().actions.iter().any(|a| a.id == "ai"));
    assert!(
        !config
            .actions_in(Place::Palette)
            .iter()
            .any(|a| a.id == "ai")
    );
    assert!(!config.actions_for(None).iter().any(|a| a.id == "ai"));
    let (sent, changed) = std::sync::mpsc::channel();
    app.listen_any(CHANGED_EVENT, move |_| {
        let _ = sent.send(());
    });
    config
        .save_settings(SettingsEntry {
            ai_actions: Some(true),
            ..SettingsEntry::default()
        })
        .unwrap();
    changed.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(config.view().settings.ai_actions);
    assert!(
        config
            .actions_in(Place::Palette)
            .iter()
            .any(|a| a.id == "ai")
    );
    assert!(config.actions_for(None).iter().any(|a| a.id == "ai"));
    config
        .save_settings(SettingsEntry {
            theme: Some(Theme::Light),
            ..SettingsEntry::default()
        })
        .unwrap();
    // Watchers may batch or duplicate events; wait until this save is visible.
    let end = std::time::Instant::now() + Duration::from_secs(5);
    while config.view().settings.theme != Theme::Light {
        changed
            .recv_timeout(end.saturating_duration_since(std::time::Instant::now()))
            .unwrap();
    }
    assert!(config.view().settings.ai_actions);
    assert!(fs::read_to_string(path).unwrap().starts_with("# keep"));
}

#[test]
fn open_file_targets_the_latest_effective_entry_and_refuses_built_in_only_actions() {
    let dir = tempfile::tempdir().unwrap();
    let config = Config::new(dir.path().join("state.json"));
    let user_path = dir.path().join("config.toml");
    fs::write(
        &user_path,
        "\n[[action]]\nid = 'builtin.push'\nlabel = 'Publish'\n",
    )
    .unwrap();
    config.inner.lock().unwrap().user_path = user_path.clone();
    config.reload();
    assert_eq!(config.file_target(None).unwrap(), (user_path.clone(), 1));
    assert_eq!(
        config.file_target(Some("builtin.push")).unwrap(),
        (user_path, 2)
    );
    assert!(config.file_target(Some("builtin.fetch")).is_err());
    fs::write(
        dir.path().join(REPO_FILE),
        "\n\n[[action]]\nid = 'builtin.push'\ncommand = 'echo repo'\n",
    )
    .unwrap();
    let app = tauri::test::mock_app();
    config.open_repo(app.handle(), dir.path(), "common");
    // An untrusted override cannot redirect the effective action's file button.
    assert_eq!(config.file_target(Some("builtin.push")).unwrap().1, 2);
    let hash = config.review().unwrap().hash;
    config
        .decide_trust(app.handle(), &hash, Trust::Trusted)
        .unwrap();
    assert_eq!(
        config.file_target(Some("builtin.push")).unwrap(),
        (dir.path().join(REPO_FILE), 3)
    );
}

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

/// Waits until `done` holds, through `changed` events, for at most 5 seconds.
fn wait_for(changed: &std::sync::mpsc::Receiver<()>, done: impl Fn() -> bool) {
    let end = std::time::Instant::now() + Duration::from_secs(5);
    while !done() {
        changed
            .recv_timeout(end.saturating_duration_since(std::time::Instant::now()))
            .expect("the watcher reloads");
    }
}

#[test]
fn an_agent_change_marks_the_action_unreviewed_until_the_window_reviews_it() {
    let dir = tempfile::tempdir().unwrap();
    let store = citadelle_core::ConfigStore::new(dir.path());
    store
        .add(
            &citadelle_core::Target::User,
            citadelle_core::Writer::Mcp,
            CONTENT,
        )
        .unwrap();
    let config = Config::new(dir.path().join("state.json"));
    config.inner.lock().unwrap().user_path = store.user_file();
    let app = tauri::test::mock_app();
    let (sent, changed) = std::sync::mpsc::channel();
    app.listen_any(CHANGED_EVENT, move |_| {
        let _ = sent.send(());
    });
    config.start(app.handle());

    assert_eq!(config.view().unreviewed, ["deploy"]);
    assert!(config.clear_unreviewed("deploy").unwrap());
    // The review comes back through the watcher, like any other write.
    wait_for(&changed, || config.view().unreviewed.is_empty());
    assert!(
        !config.clear_unreviewed("deploy").unwrap(),
        "nothing left to clear"
    );
    assert_eq!(
        store.changes(Some("deploy"))[0].writer,
        citadelle_core::Writer::Review
    );
}

#[test]
fn marks_change_only_when_the_watcher_reloads() {
    let dir = tempfile::tempdir().unwrap();
    let store = citadelle_core::ConfigStore::new(dir.path());
    let config = Config::new(dir.path().join("state.json"));
    config.inner.lock().unwrap().user_path = store.user_file();
    config.reload();
    assert!(config.view().unreviewed.is_empty());

    store
        .add(&Target::User, citadelle_core::Writer::Mcp, CONTENT)
        .unwrap();

    // Nothing reads the history or the files outside the watcher's reload.
    assert!(config.view().unreviewed.is_empty());
    assert!(config.unreviewed_changes().is_empty());
    config.reload();
    assert_eq!(config.view().unreviewed, ["deploy"]);
    assert!(config.view().actions.iter().any(|a| a.id == "deploy"));
}

#[test]
fn a_run_reviews_the_change_behind_the_mark_even_after_a_hand_edit() {
    let dir = tempfile::tempdir().unwrap();
    let store = citadelle_core::ConfigStore::new(dir.path());
    let agent = store
        .add(&Target::User, citadelle_core::Writer::Mcp, CONTENT)
        .unwrap()
        .change
        .unwrap();
    fs::write(
        store.user_file(),
        CONTENT.replace("echo deploy", "echo by hand"),
    )
    .unwrap();
    let config = Config::new(dir.path().join("state.json"));
    config.inner.lock().unwrap().user_path = store.user_file();
    config.reload();

    let view = config.view();
    assert_eq!(view.unreviewed, ["deploy"]);
    assert_eq!(
        view.unreviewed_changes["deploy"],
        std::slice::from_ref(&agent.id)
    );
    let run = confirmed_run(&config, "deploy");
    assert_eq!(run.action.command, "echo by hand");
    assert_eq!(run.reviews, [agent]);
}

#[test]
fn a_masked_user_change_is_marked_and_reviewed_by_a_run() {
    let dir = tempfile::tempdir().unwrap();
    let store = citadelle_core::ConfigStore::new(dir.path());
    let agent = store
        .add(&Target::User, citadelle_core::Writer::Mcp, CONTENT)
        .unwrap()
        .change
        .unwrap();
    let config = Config::new(dir.path().join("state.json"));
    config.inner.lock().unwrap().user_path = store.user_file();
    config.reload();
    let text = "[[action]]\nid = 'deploy'\ncommand = 'echo repo deploy'\n";
    config
        .inner
        .lock()
        .unwrap()
        .set
        .load_repo(REPO_FILE, Some(text), Trust::Trusted)
        .unwrap();

    let view = config.view();
    assert_eq!(view.unreviewed, ["deploy"]);
    assert!(view.unreviewed_changes.contains_key("deploy"));
    let run = confirmed_run(&config, "deploy");
    assert_eq!(run.action.command, "echo repo deploy");
    assert_eq!(run.reviews, [agent], "the run clears the mark it shows");
}

#[test]
fn remove_action_removes_from_the_file_that_holds_it_and_refuses_a_built_in() {
    let dir = tempfile::tempdir().unwrap();
    let config = Config::new(dir.path().join("state.json"));
    let user_path = dir.path().join("config.toml");
    fs::write(
        &user_path,
        "[[action]]\nid = 'mine'\nlabel = 'Mine'\ncommand = 'echo mine'\n",
    )
    .unwrap();
    config.inner.lock().unwrap().user_path = user_path.clone();
    let repo_path = dir.path().join(REPO_FILE);
    fs::write(
        &repo_path,
        "[[action]]\nid = 'shared'\nlabel = 'Shared'\ncommand = 'echo shared'\n",
    )
    .unwrap();
    let app = tauri::test::mock_app();
    config.open_repo(app.handle(), dir.path(), "common");
    let hash = config.review().unwrap().hash;
    config
        .decide_trust(app.handle(), &hash, Trust::Trusted)
        .unwrap();

    crate::editor::remove_action_in(&config, "mine").unwrap();
    assert!(!fs::read_to_string(&user_path).unwrap().contains("mine"));

    crate::editor::remove_action_in(&config, "shared").unwrap();
    assert!(!fs::read_to_string(&repo_path).unwrap().contains("shared"));

    let error = crate::editor::remove_action_in(&config, "builtin.push").unwrap_err();
    assert!(error.contains("built in"), "{error}");
}
