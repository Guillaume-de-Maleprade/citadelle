//! The working-directory changes pane's two zones (spec §16.1): Unstaged
//! (working tree vs index, plus untracked files) and Staged (index vs HEAD).

use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::diff::{self, BinarySizes, FileDiff, FileStatus, Hunk, RawEntry};

/// One of the two halves of the changes pane.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Zone {
    Unstaged,
    Staged,
}

/// One file in a zone: its diff in that zone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoneFile {
    #[serde(flatten)]
    pub diff: FileDiff,
    /// An untracked file, shown in Unstaged as an all-added diff.
    pub untracked: bool,
}

/// Both zones, each sorted by path relative to the repo root, and the
/// conflicted files at the top of Unstaged (spec §24.4).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkingDirChanges {
    pub unstaged: Vec<ZoneFile>,
    pub staged: Vec<ZoneFile>,
    pub conflicted: Vec<ConflictedFile>,
}

/// A file with an unresolved conflict: its working copy against HEAD, with
/// the conflict markers in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictedFile {
    #[serde(flatten)]
    pub diff: FileDiff,
    /// The conflicts left; at least 1 while any marker remains, 0 once all are gone.
    pub conflicts: usize,
}

/// The unmerged paths of an Unstaged `--raw -z` output, sorted: git prints
/// each as a combined entry (`::mode mode mode … MM`, then its path) or as a
/// `U` entry. The Unstaged diff finds no renames, so each entry has one path.
pub(crate) fn conflicted_paths(raw: &[u8]) -> Vec<String> {
    let mut fields = raw
        .split(|&byte| byte == 0)
        .map(|field| String::from_utf8_lossy(field).into_owned());
    let mut paths = Vec::new();
    while let Some(info) = fields.next() {
        let info = info.trim_start();
        if !info.starts_with(':') {
            continue;
        }
        let path = fields.next().unwrap_or_default();
        let unmerged = info.starts_with("::")
            || info
                .split(' ')
                .next_back()
                .is_some_and(|status| status.starts_with('U'));
        if unmerged {
            paths.push(path);
        }
    }
    paths.sort();
    paths.dedup();
    paths
}

/// A conflicted file from its `git diff HEAD -p` and its content on disk
/// (`None` when it was deleted).
pub(crate) fn conflicted_file(path: &str, patch: &[u8], content: Option<&[u8]>) -> ConflictedFile {
    let section = diff::parse_patch(patch)
        .into_iter()
        .next()
        .unwrap_or_default();
    let lines = section.hunks.iter().flat_map(|hunk| &hunk.lines);
    let count_of = |kind| lines.clone().filter(|line| line.kind == kind).count();
    ConflictedFile {
        diff: FileDiff {
            status: if content.is_some() {
                FileStatus::Modified
            } else {
                FileStatus::Deleted
            },
            path: path.to_owned(),
            old_path: None,
            added: count_of(diff::LineKind::Added),
            removed: count_of(diff::LineKind::Removed),
            binary: section.binary.then_some(BinarySizes {
                old_size: None,
                new_size: content.map(|bytes| bytes.len() as u64),
            }),
            hunks: section.hunks,
        },
        conflicts: content.map_or(0, |bytes| {
            crate::operation::count_conflicts(&String::from_utf8_lossy(bytes))
        }),
    }
}

/// A hunk to stage or unstage, as the zone drew it, with the lines picked in
/// it. A hunk that no longer reads the same means the file changed on disk.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HunkPick {
    /// The hunk's index in its file.
    pub index: usize,
    /// The hunk as drawn.
    pub hunk: Hunk,
    /// Indexes into the hunk's lines; `None` takes the whole hunk.
    pub lines: Option<Vec<usize>>,
}

/// Flags for every `git diff` the zones read, with every user setting that
/// would change the output turned off.
pub(crate) const DIFF_FLAGS: [&str; 7] = [
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "--no-relative",
    "--unified=3",
    "--src-prefix=a/",
    "--dst-prefix=b/",
];

/// The file diffs of one zone's `--raw -z --no-abbrev` and `-p` outputs,
/// without conflicted files, each paired with its raw entry.
pub(crate) fn zone_files(raw: &[u8], patch: &[u8]) -> Vec<(FileDiff, RawEntry)> {
    let entries = diff::parse_raw(raw);
    let conflicted: HashSet<String> = entries
        .iter()
        .filter(|entry| entry.unmerged)
        .map(|entry| entry.path.clone())
        .collect();
    let entries: Vec<RawEntry> = entries
        .into_iter()
        .filter(|entry| !conflicted.contains(&entry.path))
        .collect();
    let sections = diff::parse_patch(patch)
        .into_iter()
        .filter(|section| !section.combined)
        .collect();
    diff::pair(entries.clone(), sections)
        .into_iter()
        .zip(entries)
        .collect()
}

/// Fills binary sizes: blobs from `sizes`, the working-tree side (a null
/// blob in the Unstaged zone) from the file on disk.
pub(crate) fn fill_sizes(
    root: &Path,
    files: &mut [(FileDiff, RawEntry)],
    sizes: &HashMap<String, u64>,
    working_tree_side: bool,
) {
    for (file, entry) in files.iter_mut() {
        let Some(binary) = &mut file.binary else {
            continue;
        };
        let blob = |blob: &Option<String>| blob.as_ref().and_then(|b| sizes.get(b).copied());
        binary.old_size = blob(&entry.old_blob);
        binary.new_size = blob(&entry.new_blob);
        if working_tree_side && file.status != FileStatus::Deleted {
            binary.new_size = std::fs::metadata(root.join(&file.path))
                .ok()
                .map(|meta| meta.len());
        }
    }
}

/// The binary blobs among `files`, for one `cat-file --batch-check`.
pub(crate) fn binary_blobs(files: &[(FileDiff, RawEntry)]) -> impl Iterator<Item = &str> {
    files
        .iter()
        .filter(|(file, _)| file.binary.is_some())
        .flat_map(|(_, entry)| [entry.old_blob.as_deref(), entry.new_blob.as_deref()])
        .flatten()
}

/// Bytes git treats as binary when one of them shows in the first 8000.
fn is_binary(content: &[u8]) -> bool {
    content.iter().take(8000).any(|&byte| byte == 0)
}

/// The patch `git diff` would print for an untracked file at `path` with this
/// content, as if it were added: one hunk of `+` lines. `None` for a binary
/// file, which has no lines.
pub(crate) fn untracked_patch(path: &str, mode: &str, content: &[u8]) -> Option<Vec<u8>> {
    if is_binary(content) {
        return None;
    }
    let mut patch = format!(
        "diff --git a/{path} b/{path}\nnew file mode {mode}\n--- /dev/null\n+++ b/{path}\n"
    )
    .into_bytes();
    let lines: Vec<&[u8]> = content.split_inclusive(|&byte| byte == b'\n').collect();
    if lines.is_empty() {
        return Some(patch);
    }
    patch.extend_from_slice(format!("@@ -0,0 +1,{} @@\n", lines.len()).as_bytes());
    for line in &lines {
        patch.push(b'+');
        patch.extend_from_slice(line);
    }
    if !content.ends_with(b"\n") {
        patch.extend_from_slice(b"\n\\ No newline at end of file\n");
    }
    Some(patch)
}

/// The mode an untracked file gets when staged.
pub(crate) fn untracked_mode(path: &Path) -> &'static str {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if std::fs::metadata(path).is_ok_and(|meta| meta.permissions().mode() & 0o111 != 0) {
            return "100755";
        }
    }
    let _ = path;
    "100644"
}

/// An untracked file as the Unstaged zone shows it.
pub(crate) fn untracked_file(root: &Path, path: &str) -> ZoneFile {
    let full = root.join(path);
    let content = std::fs::read(&full).unwrap_or_default();
    let (hunks, binary) = match untracked_patch(path, untracked_mode(&full), &content) {
        Some(patch) => {
            let hunks = diff::parse_patch(&patch)
                .into_iter()
                .next()
                .map(|section| section.hunks)
                .unwrap_or_default();
            (hunks, None)
        }
        None => (
            Vec::new(),
            Some(BinarySizes {
                old_size: None,
                new_size: Some(content.len() as u64),
            }),
        ),
    };
    let added = hunks.iter().map(|hunk| hunk.lines.len()).sum();
    ZoneFile {
        diff: FileDiff {
            status: FileStatus::Added,
            path: path.to_owned(),
            old_path: None,
            added,
            removed: 0,
            binary,
            hunks,
        },
        untracked: true,
    }
}

/// The NUL-separated paths of `git ls-files -z`.
pub(crate) fn parse_paths(output: &[u8]) -> Vec<String> {
    output
        .split(|&byte| byte == 0)
        .filter(|path| !path.is_empty())
        .map(|path| String::from_utf8_lossy(path).into_owned())
        .collect()
}

/// Sorts a zone by path, the one rule for both zones (spec §16.1).
pub(crate) fn sort(files: &mut [ZoneFile]) {
    files.sort_by(|a, b| a.diff.path.cmp(&b.diff.path));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_untracked_file_reads_as_one_hunk_of_added_lines() {
        let patch = untracked_patch("a b.txt", "100644", b"one\r\ntwo").unwrap();

        assert_eq!(
            String::from_utf8(patch).unwrap(),
            "diff --git a/a b.txt b/a b.txt\nnew file mode 100644\n--- /dev/null\n+++ b/a b.txt\n\
             @@ -0,0 +1,2 @@\n+one\r\n+two\n\\ No newline at end of file\n"
        );
    }

    #[test]
    fn an_untracked_file_with_a_nul_byte_is_binary() {
        assert_eq!(untracked_patch("x.bin", "100644", b"a\0b"), None);
    }
}
