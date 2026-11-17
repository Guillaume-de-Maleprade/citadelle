//! The real Recycle Bin (spec §16.4). Ignored by default: each run leaves a
//! small file in the Recycle Bin of the machine running it. Run it with
//! `cargo test -p citadelle-git --test recycle_bin -- --ignored`.

#![cfg(windows)]

#[test]
#[ignore = "puts a file in this machine's Recycle Bin"]
fn recycle_moves_the_file_out_of_the_folder() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("citadelle recycle test ünï.txt");
    std::fs::write(&path, "discard me\n").unwrap();

    citadelle_git::recycle(&path).unwrap();

    assert!(!path.exists());
}

#[test]
fn recycling_a_missing_file_fails() {
    let dir = tempfile::tempdir().unwrap();

    assert!(citadelle_git::recycle(&dir.path().join("missing.txt")).is_err());
}
