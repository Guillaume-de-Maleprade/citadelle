//! What `cli.rs` and `mcp.rs` share: a temp `%APPDATA%` and a temp repo.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use citadelle_core::USER_FOLDER_NAME;
use tempfile::TempDir;

/// A temp `%APPDATA%`, holding `Citadelle\config.toml` when given.
pub struct Home {
    pub appdata: TempDir,
}

impl Home {
    pub fn new(user_file: Option<&str>) -> Self {
        let appdata = tempfile::tempdir().unwrap();
        let home = Self { appdata };
        if let Some(text) = user_file {
            fs::create_dir_all(home.user_folder()).unwrap();
            fs::write(home.user_folder().join("config.toml"), text).unwrap();
        }
        home
    }

    pub fn user_text(&self) -> String {
        fs::read_to_string(self.user_folder().join("config.toml")).unwrap_or_default()
    }

    fn user_folder(&self) -> PathBuf {
        self.appdata.path().join(USER_FOLDER_NAME)
    }
}

/// A fresh git repo holding `.citadelle.toml` when given.
pub fn repo(repo_file: Option<&str>) -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    let status = Command::new("git")
        .args(["init", "-q", "-b", "main"])
        .current_dir(dir.path())
        .status()
        .unwrap();
    assert!(status.success());
    if let Some(text) = repo_file {
        fs::write(dir.path().join(".citadelle.toml"), text).unwrap();
    }
    dir
}

pub fn arg(path: &Path) -> &str {
    path.to_str().unwrap()
}

/// Trusts the repo file as it is now, as the window would.
pub fn trust(home: &Home, repo: &Path, text: &str) {
    let common_dir = citadelle_git::Repo::open(repo).unwrap().common_dir;
    let mut history = citadelle_core::TrustHistory::default();
    history.trust(&citadelle_core::hash_repo_file(text.as_bytes()), text);
    let state = home.user_folder().join("state.json");
    citadelle_core::save_trust_history(&state, &common_dir, &history).unwrap();
}
