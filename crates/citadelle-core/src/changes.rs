//! The config change history (spec §29.2): one JSON file per change in
//! `%APPDATA%\Citadelle\changes\`, named by its sortable, time-based id; the
//! last 100 are kept.

use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use toml_edit::DocumentMut;

use crate::entry;
use crate::trust::hash_repo_file;

/// How many config changes are kept.
const KEPT: usize = 100;

/// Who made a config change.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Writer {
    /// The action editor in the window.
    Form,
    Cli,
    Mcp,
    /// The window cleared an unreviewed mark (spec §32.2); the action's entry
    /// is the same before and after.
    Review,
}

impl Writer {
    pub fn as_str(self) -> &'static str {
        match self {
            Writer::Form => "form",
            Writer::Cli => "cli",
            Writer::Mcp => "mcp",
            Writer::Review => "review",
        }
    }
}

/// One recorded edit to one action in one config file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigChange {
    /// Sortable and time-based: a later change has a greater id.
    pub id: String,
    /// UTC, RFC 3339.
    pub time: String,
    pub writer: Writer,
    /// `"user"` for the user file, else the repo file's absolute path.
    pub file: String,
    /// The repo's common git dir, which keys its trust record (spec §32.1);
    /// only for repo file changes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trust_key: Option<String>,
    /// The action id.
    pub action: String,
    /// The action's entry before, as one `[[action]]` block; empty for a creation.
    pub before: String,
    /// The entry after; empty for a removal.
    pub after: String,
    /// The change this one undid, when it is an undo.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub undoes: Option<String>,
    /// The MCP revision confirmed by this review.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reviews: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pending_hash: Option<String>,
}

impl ConfigChange {
    pub fn matches_after(&self, text: &str) -> bool {
        text.parse::<DocumentMut>().is_ok_and(|document| {
            entry::same(&entry::text_of(&document, &self.action), &self.after)
        })
    }

    /// A higher layer can hide fields from this revision in the effective action.
    pub fn masked_by(&self, text: &str) -> bool {
        let Ok(document) = text.parse::<DocumentMut>() else {
            return false;
        };
        let block = entry::text_of(&document, &self.action);
        let Ok(override_entry) = entry::parse_block(&block) else {
            return false;
        };
        crate::form::field_diffs(&self.before, &self.after)
            .iter()
            .any(|field| override_entry.contains_key(&field.field))
    }
}

/// The value `file` holds for the user file.
pub(crate) const USER_FILE: &str = "user";

/// Every change in `folder`, newest first. A file that doesn't read as a
/// change is skipped.
pub(crate) fn list(folder: &Path) -> Vec<ConfigChange> {
    let mut recovered = Vec::new();
    if let Ok(entries) = fs::read_dir(folder) {
        for path in entries.flatten().map(|entry| entry.path()) {
            if path.extension().is_none_or(|ext| ext != "pending") {
                continue;
            }
            let Some(change) = fs::read_to_string(&path)
                .ok()
                .and_then(|text| serde_json::from_str::<ConfigChange>(&text).ok())
            else {
                continue;
            };
            let target = if change.file == USER_FILE {
                folder
                    .parent()
                    .unwrap_or(folder)
                    .join(crate::store::USER_FILE_NAME)
            } else {
                PathBuf::from(&change.file)
            };
            if let Some(hash) = &change.pending_hash
                && fs::read_to_string(target).is_ok_and(|text| {
                    hash_repo_file(text.as_bytes()) == *hash
                        || (!entry::same(&change.before, &change.after)
                            && change.matches_after(&text))
                })
            {
                if commit(folder, &change).is_err() {
                    recovered.push(change);
                }
            }
        }
    }
    let mut changes: Vec<ConfigChange> = files(folder)
        .iter()
        .filter_map(|path| fs::read_to_string(path).ok())
        .filter_map(|text| serde_json::from_str(&text).ok())
        .collect();
    changes.extend(recovered);
    changes.sort_by(|a, b| b.id.cmp(&a.id));
    changes.dedup_by(|a, b| a.id == b.id);
    for change in &mut changes {
        change.pending_hash = None;
    }
    changes
}

/// Stores `change` under a new id later than every stored one, fills in its
/// id and time, then deletes all but the last 100.
pub(crate) fn record(folder: &Path, mut change: ConfigChange) -> io::Result<ConfigChange> {
    fs::create_dir_all(folder)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let newest = files(folder)
        .iter()
        .filter_map(|path| path.file_stem()?.to_str()?.parse::<u128>().ok())
        .max();
    let mut id = now.as_nanos().max(newest.map_or(0, |newest| newest + 1));
    change.time = rfc3339(now.as_secs(), now.subsec_millis());
    loop {
        change.id = format!("{id:020}");
        let path = folder.join(format!("{}.pending", change.id));
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                if folder.join(format!("{}.json", change.id)).exists() {
                    drop(file);
                    fs::remove_file(&path)?;
                    id += 1;
                    continue;
                }
                let text = serde_json::to_string_pretty(&change).map_err(io::Error::other)?;
                file.write_all(text.as_bytes())?;
                file.sync_all()?;
                break;
            }
            Err(error) if error.kind() == ErrorKind::AlreadyExists => id += 1,
            Err(error) => return Err(error),
        }
    }
    if change.pending_hash.is_none() {
        commit(folder, &change)?;
    }
    Ok(change)
}

pub(crate) fn commit(folder: &Path, change: &ConfigChange) -> io::Result<()> {
    let pending = folder.join(format!("{}.pending", change.id));
    let stored = folder.join(format!("{}.json", change.id));
    match fs::rename(pending, &stored) {
        Ok(()) => prune(folder),
        Err(error) if error.kind() == ErrorKind::NotFound && stored.is_file() => {}
        Err(error) => return Err(error),
    }
    Ok(())
}

pub(crate) fn cancel(folder: &Path, change: &ConfigChange) {
    let _ = fs::remove_file(folder.join(format!("{}.pending", change.id)));
}

fn prune(folder: &Path) {
    let mut stored = files(folder);
    if stored.len() > KEPT {
        stored.sort();
        for old in &stored[..stored.len() - KEPT] {
            let _ = fs::remove_file(old);
        }
    }
}

fn files(folder: &Path) -> Vec<PathBuf> {
    fs::read_dir(folder)
        .map(|entries| {
            entries
                .filter_map(|entry| entry.ok().map(|entry| entry.path()))
                .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
                .collect()
        })
        .unwrap_or_default()
}

/// `YYYY-MM-DDTHH:MM:SS.mmmZ` for a time in seconds since the epoch.
fn rfc3339(seconds: u64, millis: u32) -> String {
    let days = (seconds / 86_400) as i64;
    let rest = seconds % 86_400;
    let (year, month, day) = civil(days);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{millis:03}Z",
        rest / 3600,
        rest / 60 % 60,
        rest % 60
    )
}

/// The calendar date of a day count since 1970-01-01 (Howard Hinnant's
/// `civil_from_days`).
fn civil(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = yoe + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

#[cfg(test)]
mod tests {
    use super::rfc3339;

    #[test]
    fn formats_utc_times() {
        assert_eq!(rfc3339(0, 0), "1970-01-01T00:00:00.000Z");
        // 2024-02-29T12:34:56Z, a leap day.
        assert_eq!(rfc3339(1_709_210_096, 7), "2024-02-29T12:34:56.007Z");
    }
}
