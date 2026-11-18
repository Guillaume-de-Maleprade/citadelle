//! Repo file trust (spec §8): a repo file is trusted, untrusted or ignored,
//! decided by the SHA-256 hash of its raw bytes and the repo's trust history.

use std::collections::BTreeMap;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::state::{read_key, update_key};

/// The key the trust histories live under in `state.json`, by common git dir.
const TRUST_KEY: &str = "repoTrust";

/// Where a repo file stands (spec §8).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Trust {
    Trusted,
    #[default]
    Untrusted,
    Ignored,
}

/// The lowercase hex SHA-256 of a repo file's raw bytes.
pub fn hash_repo_file(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// One repo's trust history (spec §8): every trusted hash, every ignored
/// hash, and a copy of the latest trusted content, the base for the review diff.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TrustHistory {
    pub trusted: Vec<String>,
    pub ignored: Vec<String>,
    pub latest_trusted: Option<String>,
}

impl TrustHistory {
    /// A hash that matches any trusted hash is trusted at once.
    pub fn trust_of(&self, hash: &str) -> Trust {
        if self.trusted.iter().any(|known| known == hash) {
            Trust::Trusted
        } else if self.ignored.iter().any(|known| known == hash) {
            Trust::Ignored
        } else {
            Trust::Untrusted
        }
    }

    /// Trusts `hash`, keeping `content` as the base for the next review diff.
    pub fn trust(&mut self, hash: &str, content: &str) {
        self.ignored.retain(|known| known != hash);
        if !self.trusted.iter().any(|known| known == hash) {
            self.trusted.push(hash.to_owned());
        }
        self.latest_trusted = Some(content.to_owned());
    }

    /// Ignores `hash`: it stays without effect and shows no banner.
    pub fn ignore(&mut self, hash: &str) {
        self.trusted.retain(|known| known != hash);
        if !self.ignored.iter().any(|known| known == hash) {
            self.ignored.push(hash.to_owned());
        }
    }
}

/// The trust history of the repo whose common git dir is `common_dir`;
/// empty when app state has none.
pub fn load_trust_history(path: &Path, common_dir: &str) -> TrustHistory {
    all(path).remove(common_dir).unwrap_or_default()
}

/// Saves one repo's trust history, keeping the other repos' and every other
/// key of app state.
pub fn save_trust_history(path: &Path, common_dir: &str, history: &TrustHistory) -> io::Result<()> {
    update_key(path, TRUST_KEY, |value| {
        let mut histories: BTreeMap<String, TrustHistory> = value
            .and_then(|value| serde_json::from_value(value).ok())
            .unwrap_or_default();
        histories.insert(common_dir.to_owned(), history.clone());
        serde_json::to_value(histories).map_err(io::Error::other)
    })
}

/// Changes one repo's trust history as read fresh from app state, under the
/// app state lock, so a decision in the window and a CLI or MCP write to the
/// repo file (spec §32.1) never lose each other's hashes. Returns the result.
pub fn update_trust_history(
    path: &Path,
    common_dir: &str,
    change: impl FnOnce(&mut TrustHistory),
) -> io::Result<TrustHistory> {
    let mut result = TrustHistory::default();
    update_key(path, TRUST_KEY, |value| {
        let mut histories: BTreeMap<String, TrustHistory> = value
            .and_then(|value| serde_json::from_value(value).ok())
            .unwrap_or_default();
        let history = histories.entry(common_dir.to_owned()).or_default();
        change(history);
        result = history.clone();
        serde_json::to_value(histories).map_err(io::Error::other)
    })?;
    Ok(result)
}

fn all(path: &Path) -> BTreeMap<String, TrustHistory> {
    read_key(path, TRUST_KEY)
        .and_then(|value: Value| serde_json::from_value(value).ok())
        .unwrap_or_default()
}
