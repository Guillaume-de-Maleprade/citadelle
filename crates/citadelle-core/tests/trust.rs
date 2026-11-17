//! Repo file trust (spec §8): hashing, trust history and its place in app state.

use citadelle_core::{Trust, TrustHistory, hash_repo_file, load_trust_history, save_trust_history};

#[test]
fn the_hash_is_the_sha256_of_the_raw_bytes() {
    assert_eq!(
        hash_repo_file(b"abc"),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    // Any byte change, a comment included, gives another hash.
    assert_ne!(
        hash_repo_file(b"[[action]]\n"),
        hash_repo_file(b"# note\n[[action]]\n")
    );
}

#[test]
fn a_hash_never_seen_is_untrusted() {
    assert_eq!(TrustHistory::default().trust_of("aa"), Trust::Untrusted);
}

#[test]
fn trusting_records_the_hash_and_keeps_the_content_as_the_diff_base() {
    let mut history = TrustHistory::default();
    history.ignore("old");
    history.trust("old", "first");
    history.trust("new", "second");

    assert_eq!(history.trust_of("old"), Trust::Trusted);
    assert_eq!(history.trust_of("new"), Trust::Trusted);
    assert_eq!(history.latest_trusted.as_deref(), Some("second"));
}

#[test]
fn ignoring_records_the_hash_and_keeps_the_diff_base() {
    let mut history = TrustHistory::default();
    history.trust("a", "first");
    history.ignore("b");

    assert_eq!(history.trust_of("b"), Trust::Ignored);
    assert_eq!(history.latest_trusted.as_deref(), Some("first"));
}

#[test]
fn trust_history_lives_in_app_state_per_common_git_dir() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    std::fs::write(&path, r#"{"layout":{"zoneOrientation":"stacked"}}"#).unwrap();
    let mut history = TrustHistory::default();
    history.trust("a", "content");

    save_trust_history(&path, "C:/code/app/.git", &history).unwrap();

    assert_eq!(load_trust_history(&path, "C:/code/app/.git"), history);
    assert_eq!(
        load_trust_history(&path, "C:/code/other/.git"),
        TrustHistory::default()
    );
    let saved: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(saved["layout"]["zoneOrientation"], "stacked");
    assert_eq!(saved["repoTrust"]["C:/code/app/.git"]["trusted"][0], "a");
}

#[test]
fn saving_trust_and_layout_concurrently_keeps_both() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    let mut history = TrustHistory::default();
    history.trust("approved", "reviewed content");
    let layout = citadelle_core::Layout {
        zone_orientation: citadelle_core::ZoneOrientation::Stacked,
        ..Default::default()
    };
    let barrier = std::sync::Barrier::new(2);
    let (trust_result, layout_result) = std::thread::scope(|scope| {
        let trust = scope.spawn(|| {
            let mut result = Ok(());
            for _ in 0..20 {
                barrier.wait();
                result = save_trust_history(&path, "common-dir", &history).and(result);
            }
            result
        });
        let layout_save = scope.spawn(|| {
            let mut result = Ok(());
            for _ in 0..20 {
                barrier.wait();
                result = citadelle_core::save_layout(&path, &layout).and(result);
            }
            result
        });
        (trust.join().unwrap(), layout_save.join().unwrap())
    });
    trust_result.unwrap();
    layout_result.unwrap();
    assert_eq!(load_trust_history(&path, "common-dir"), history);
    assert_eq!(citadelle_core::load_layout(&path), layout);
}
