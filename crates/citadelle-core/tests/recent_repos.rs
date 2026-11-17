use citadelle_core::{
    Layout, RecentRepo, forget_repo, load_layout, load_recent_repos, remember_repo, save_layout,
};

/// A forward-slash path, as `git rev-parse --show-toplevel` prints it.
fn slashed(path: &std::path::Path) -> String {
    path.display().to_string().replace('\\', "/")
}

#[test]
fn no_state_file_means_no_recent_repos() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(load_recent_repos(&dir.path().join("state.json")), vec![]);
}

#[test]
fn an_opened_repo_goes_first_and_is_listed_once() {
    let dir = tempfile::tempdir().unwrap();
    let state = dir.path().join("Citadelle").join("state.json");
    let a = slashed(&dir.path().join("a"));
    let b = slashed(&dir.path().join("b"));
    std::fs::create_dir_all(dir.path().join("a")).unwrap();
    std::fs::create_dir_all(dir.path().join("b")).unwrap();

    remember_repo(&state, &a).unwrap();
    remember_repo(&state, &b).unwrap();
    remember_repo(&state, &a).unwrap();

    assert_eq!(
        load_recent_repos(&state),
        vec![
            RecentRepo {
                path: a,
                missing: false
            },
            RecentRepo {
                path: b,
                missing: false
            },
        ]
    );
}

#[test]
fn the_list_keeps_the_twenty_most_recent() {
    let dir = tempfile::tempdir().unwrap();
    let state = dir.path().join("state.json");
    for n in 0..25 {
        remember_repo(&state, &format!("C:/code/repo-{n}")).unwrap();
    }

    let recent = load_recent_repos(&state);

    assert_eq!(recent.len(), 20);
    assert_eq!(recent[0].path, "C:/code/repo-24");
    assert_eq!(recent[19].path, "C:/code/repo-5");
}

#[test]
fn a_repo_that_no_longer_exists_is_listed_as_missing_until_removed() {
    let dir = tempfile::tempdir().unwrap();
    let state = dir.path().join("state.json");
    let gone = slashed(&dir.path().join("gone"));
    let here = slashed(dir.path());
    remember_repo(&state, &gone).unwrap();
    remember_repo(&state, &here).unwrap();

    assert_eq!(
        load_recent_repos(&state),
        vec![
            RecentRepo {
                path: here.clone(),
                missing: false
            },
            RecentRepo {
                path: gone.clone(),
                missing: true
            },
        ]
    );

    forget_repo(&state, &gone).unwrap();
    assert_eq!(
        load_recent_repos(&state),
        vec![RecentRepo {
            path: here,
            missing: false
        }]
    );
}

#[test]
fn recent_repos_and_the_layout_share_the_state_file() {
    let dir = tempfile::tempdir().unwrap();
    let state = dir.path().join("state.json");
    let layout = Layout {
        zone_orientation: citadelle_core::ZoneOrientation::Stacked,
        ..Layout::default()
    };
    save_layout(&state, &layout).unwrap();

    remember_repo(&state, "C:/code/a").unwrap();
    save_layout(&state, &layout).unwrap();

    assert_eq!(load_layout(&state), layout);
    assert_eq!(load_recent_repos(&state)[0].path, "C:/code/a");
}

#[test]
fn concurrent_layout_and_recent_updates_keep_each_others_state() {
    let dir = tempfile::tempdir().unwrap();
    let state = dir.path().join("state.json");
    let ready = std::sync::Barrier::new(4);
    let layout = Layout {
        zone_orientation: citadelle_core::ZoneOrientation::Stacked,
        ..Layout::default()
    };

    std::thread::scope(|threads| {
        let handles: Vec<_> = ["C:/code/a", "C:/code/b", "C:/code/c"]
            .into_iter()
            .map(|root| {
                let ready = &ready;
                let state = &state;
                threads.spawn(move || {
                    ready.wait();
                    remember_repo(state, root).unwrap();
                })
            })
            .collect();
        ready.wait();
        save_layout(&state, &layout).unwrap();
        for handle in handles {
            handle.join().unwrap();
        }
    });

    let mut roots: Vec<_> = load_recent_repos(&state)
        .into_iter()
        .map(|repo| repo.path)
        .collect();
    roots.sort();
    assert_eq!(roots, ["C:/code/a", "C:/code/b", "C:/code/c"]);
    assert_eq!(load_layout(&state), layout);
}
