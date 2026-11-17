//! A commit's file diffs, from `git show --raw -z` and `git show -p` (spec §15).

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

/// One hunk of a unified diff.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hunk {
    /// The `@@ -a,b +c,d @@ …` line as git printed it.
    pub header: String,
    pub lines: Vec<DiffLine>,
}

/// One line of a hunk, with its numbers in the old and new file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub kind: LineKind,
    pub old_line: Option<u32>,
    pub new_line: Option<u32>,
    /// The line without its `+`, `-` or space prefix and without line ending.
    pub text: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LineKind {
    Context,
    Added,
    Removed,
}

/// One changed file of a commit, shown as a card (spec §15).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub status: FileStatus,
    /// The path after the change.
    pub path: String,
    /// The path before a rename or copy.
    pub old_path: Option<String>,
    pub added: usize,
    pub removed: usize,
    /// Set for a binary file, which shows its header only.
    pub binary: Option<BinarySizes>,
    pub hunks: Vec<Hunk>,
}

/// A binary file's sizes in bytes; `None` on the side where it doesn't exist.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BinarySizes {
    pub old_size: Option<u64>,
    pub new_size: Option<u64>,
}

/// The status letter on a file card, as git's `--raw` prints it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum FileStatus {
    #[serde(rename = "A")]
    Added,
    #[serde(rename = "M")]
    Modified,
    #[serde(rename = "D")]
    Deleted,
    #[serde(rename = "R")]
    Renamed,
    #[serde(rename = "C")]
    Copied,
    #[serde(rename = "T")]
    TypeChanged,
}

/// One `git show --raw -z --no-abbrev` entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RawEntry {
    pub status: FileStatus,
    pub old_path: Option<String>,
    pub path: String,
    /// Blob ids; `None` on the side where the file doesn't exist.
    pub old_blob: Option<String>,
    pub new_blob: Option<String>,
    /// A conflicted path (status `U`), which the zones leave to the Conflicted group.
    pub unmerged: bool,
}

/// Parses `--raw -z --no-abbrev` output: for each file, the
/// `:oldmode newmode oldblob newblob STATUS` field then one path, or two
/// (source, destination) for a rename or copy, all NUL-terminated.
pub(crate) fn parse_raw(output: &[u8]) -> Vec<RawEntry> {
    let mut fields = output
        .split(|&byte| byte == 0)
        .map(|field| String::from_utf8_lossy(field).into_owned());
    let mut entries = Vec::new();
    while let Some(info) = fields.next() {
        // `--format=` may leave a blank line before the first entry.
        let Some(info) = info.trim_start().strip_prefix(':') else {
            continue;
        };
        let parts: Vec<&str> = info.split(' ').collect();
        let [_, _, old_blob, new_blob, status] = parts[..] else {
            continue;
        };
        let unmerged = status.starts_with('U');
        let status = match status.as_bytes().first() {
            Some(b'A') => FileStatus::Added,
            Some(b'D') => FileStatus::Deleted,
            Some(b'R') => FileStatus::Renamed,
            Some(b'C') => FileStatus::Copied,
            Some(b'T') => FileStatus::TypeChanged,
            _ => FileStatus::Modified,
        };
        let first = fields.next().unwrap_or_default();
        let (old_path, path) = match status {
            FileStatus::Renamed | FileStatus::Copied => {
                (Some(first), fields.next().unwrap_or_default())
            }
            _ => (None, first),
        };
        let blob = |id: &str| (!id.bytes().all(|b| b == b'0')).then(|| id.to_owned());
        entries.push(RawEntry {
            status,
            old_path,
            path,
            old_blob: blob(old_blob),
            new_blob: blob(new_blob),
            unmerged,
        });
    }
    entries
}

/// Pairs each raw entry with its patch sections, in the order git prints both.
/// A type change prints as two sections (a deletion, then a creation).
pub(crate) fn pair(entries: Vec<RawEntry>, sections: Vec<PatchSection>) -> Vec<FileDiff> {
    let mut sections = sections.into_iter();
    entries
        .into_iter()
        .map(|entry| {
            let count = if entry.status == FileStatus::TypeChanged {
                2
            } else {
                1
            };
            let mut binary = false;
            let mut hunks = Vec::new();
            for section in sections.by_ref().take(count) {
                binary |= section.binary;
                hunks.extend(section.hunks);
            }
            let lines = hunks.iter().flat_map(|hunk| &hunk.lines);
            let count_of = |kind| lines.clone().filter(|line| line.kind == kind).count();
            FileDiff {
                status: entry.status,
                added: count_of(LineKind::Added),
                removed: count_of(LineKind::Removed),
                path: entry.path,
                old_path: entry.old_path,
                binary: binary.then_some(BinarySizes {
                    old_size: None,
                    new_size: None,
                }),
                hunks,
            }
        })
        .collect()
}

/// The blob ids of the binary files among `files`, which pair one to one
/// with `entries`.
pub(crate) fn binary_blobs<'a>(files: &[FileDiff], entries: &'a [RawEntry]) -> Vec<&'a str> {
    files
        .iter()
        .zip(entries)
        .filter(|(file, _)| file.binary.is_some())
        .flat_map(|(_, entry)| [entry.old_blob.as_deref(), entry.new_blob.as_deref()])
        .flatten()
        .collect()
}

/// Fills the binary files' sizes from `sizes` (by blob id).
pub(crate) fn fill_sizes(
    files: &mut [FileDiff],
    entries: &[RawEntry],
    sizes: &HashMap<String, u64>,
) {
    for (file, entry) in files.iter_mut().zip(entries) {
        if let Some(binary) = &mut file.binary {
            let size = |blob: &Option<String>| blob.as_ref().and_then(|b| sizes.get(b).copied());
            binary.old_size = size(&entry.old_blob);
            binary.new_size = size(&entry.new_blob);
        }
    }
}

/// Parses `git cat-file --batch-check` output (`<id> <type> <size>` lines)
/// into sizes by object id.
pub(crate) fn parse_sizes(output: &[u8]) -> HashMap<String, u64> {
    String::from_utf8_lossy(output)
        .lines()
        .filter_map(|line| {
            let mut parts = line.split(' ');
            let id = parts.next()?;
            let _kind = parts.next()?;
            let size = parts.next()?.parse().ok()?;
            Some((id.to_owned(), size))
        })
        .collect()
}

/// One `diff --git` section of a patch.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub(crate) struct PatchSection {
    pub binary: bool,
    /// A combined (`diff --cc`) section, printed for a conflicted file.
    pub combined: bool,
    pub hunks: Vec<Hunk>,
}

/// Splits `git show -p` output into its `diff --git` sections, in order.
pub(crate) fn parse_patch(output: &[u8]) -> Vec<PatchSection> {
    let mut sections: Vec<PatchSection> = Vec::new();
    // Old and new lines still due in the current hunk.
    let mut due = (0u32, 0u32);
    let mut next = (0u32, 0u32);
    for raw in output.split(|&byte| byte == b'\n') {
        let raw = raw.strip_suffix(b"\r").unwrap_or(raw);
        let text = String::from_utf8_lossy(raw);
        if due != (0, 0) {
            let Some(section) = sections.last_mut() else {
                break;
            };
            let Some(hunk) = section.hunks.last_mut() else {
                break;
            };
            let (kind, rest) = match raw.first() {
                Some(b'+') => (LineKind::Added, &text[1..]),
                Some(b'-') => (LineKind::Removed, &text[1..]),
                Some(b'\\') => continue, // "\ No newline at end of file"
                Some(_) => (LineKind::Context, &text[1..]),
                None => (LineKind::Context, ""),
            };
            let (old_line, new_line) = match kind {
                LineKind::Added => (None, Some(next.1)),
                LineKind::Removed => (Some(next.0), None),
                LineKind::Context => (Some(next.0), Some(next.1)),
            };
            if old_line.is_some() {
                next.0 += 1;
                due.0 = due.0.saturating_sub(1);
            }
            if new_line.is_some() {
                next.1 += 1;
                due.1 = due.1.saturating_sub(1);
            }
            hunk.lines.push(DiffLine {
                kind,
                old_line,
                new_line,
                text: rest.to_owned(),
            });
        } else if text.starts_with("diff --git ") || text.starts_with("diff --cc ") {
            sections.push(PatchSection {
                combined: text.starts_with("diff --cc "),
                ..PatchSection::default()
            });
        } else if let Some(section) = sections.last_mut() {
            if let Some((old, new)) = parse_hunk_header(&text) {
                next = (old.0, new.0);
                due = (old.1, new.1);
                section.hunks.push(Hunk {
                    header: text.into_owned(),
                    lines: Vec::new(),
                });
            } else if section.hunks.is_empty()
                && (text.starts_with("Binary files ") || text == "GIT binary patch")
            {
                section.binary = true;
            }
        }
    }
    sections
}

/// `@@ -a,b +c,d @@ …` into `((a, b), (c, d))`; a missing count is 1.
fn parse_hunk_header(line: &str) -> Option<((u32, u32), (u32, u32))> {
    let rest = line.strip_prefix("@@ -")?;
    let (ranges, _) = rest.split_once(" @@")?;
    let (old, new) = ranges.split_once(" +")?;
    let range = |range: &str| -> Option<(u32, u32)> {
        match range.split_once(',') {
            Some((start, count)) => Some((start.parse().ok()?, count.parse().ok()?)),
            None => Some((range.parse().ok()?, 1)),
        }
    };
    Some((range(old)?, range(new)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(kind: LineKind, old: Option<u32>, new: Option<u32>, text: &str) -> DiffLine {
        DiffLine {
            kind,
            old_line: old,
            new_line: new,
            text: text.into(),
        }
    }

    #[test]
    fn numbers_the_lines_of_a_hunk() {
        let patch = "diff --git a/src/lib.rs b/src/lib.rs\n\
                     index 1111111..2222222 100644\n\
                     --- a/src/lib.rs\n\
                     +++ b/src/lib.rs\n\
                     @@ -10,3 +10,3 @@ fn main() {\n \
                     keep\n\
                     -old\n\
                     +new\n \
                     keep too\n";
        assert_eq!(
            parse_patch(patch.as_bytes()),
            vec![PatchSection {
                binary: false,
                combined: false,
                hunks: vec![Hunk {
                    header: "@@ -10,3 +10,3 @@ fn main() {".into(),
                    lines: vec![
                        line(LineKind::Context, Some(10), Some(10), "keep"),
                        line(LineKind::Removed, Some(11), None, "old"),
                        line(LineKind::Added, None, Some(11), "new"),
                        line(LineKind::Context, Some(12), Some(12), "keep too"),
                    ],
                }],
            }]
        );
    }

    const A: &str = "1111111111111111111111111111111111111111";
    const B: &str = "2222222222222222222222222222222222222222";
    const NULL: &str = "0000000000000000000000000000000000000000";

    #[test]
    fn reads_raw_entries_with_renames_and_odd_paths() {
        let raw = format!(
            ":100644 100644 {A} {B} M\0src/ünï code.rs\0\
             :100644 100644 {A} {B} R087\0old\tname.txt\0new name.txt\0\
             :000000 100644 {NULL} {B} A\0added.bin\0"
        );
        assert_eq!(
            parse_raw(raw.as_bytes()),
            vec![
                RawEntry {
                    status: FileStatus::Modified,
                    old_path: None,
                    path: "src/ünï code.rs".into(),
                    old_blob: Some(A.into()),
                    new_blob: Some(B.into()),
                    unmerged: false,
                },
                RawEntry {
                    status: FileStatus::Renamed,
                    old_path: Some("old\tname.txt".into()),
                    path: "new name.txt".into(),
                    old_blob: Some(A.into()),
                    new_blob: Some(B.into()),
                    unmerged: false,
                },
                RawEntry {
                    status: FileStatus::Added,
                    old_path: None,
                    path: "added.bin".into(),
                    old_blob: None,
                    new_blob: Some(B.into()),
                    unmerged: false,
                },
            ]
        );
    }

    fn entry(status: FileStatus, path: &str) -> RawEntry {
        RawEntry {
            status,
            old_path: None,
            path: path.into(),
            old_blob: Some(A.into()),
            new_blob: Some(B.into()),
            unmerged: false,
        }
    }

    #[test]
    fn pairs_entries_with_sections_and_counts_changed_lines() {
        let hunk = |lines: Vec<DiffLine>| Hunk {
            header: "@@".into(),
            lines,
        };
        let sections = vec![
            PatchSection {
                binary: false,
                combined: false,
                hunks: vec![hunk(vec![
                    line(LineKind::Removed, Some(1), None, "a"),
                    line(LineKind::Added, None, Some(1), "b"),
                    line(LineKind::Added, None, Some(2), "c"),
                ])],
            },
            // A type change prints as a deletion then a creation.
            PatchSection {
                binary: false,
                combined: false,
                hunks: vec![hunk(vec![line(LineKind::Removed, Some(1), None, "target")])],
            },
            PatchSection {
                binary: false,
                combined: false,
                hunks: vec![hunk(vec![line(LineKind::Added, None, Some(1), "text")])],
            },
            PatchSection {
                binary: true,
                combined: false,
                hunks: vec![],
            },
        ];
        let files = pair(
            vec![
                entry(FileStatus::Modified, "a.txt"),
                entry(FileStatus::TypeChanged, "link"),
                entry(FileStatus::Modified, "logo.png"),
            ],
            sections,
        );
        assert_eq!(files.len(), 3);
        assert_eq!((files[0].added, files[0].removed), (2, 1));
        assert_eq!(files[0].binary, None);
        assert_eq!(files[1].path, "link");
        assert_eq!((files[1].added, files[1].removed), (1, 1));
        assert_eq!(files[1].hunks.len(), 2);
        assert_eq!(
            files[2].binary,
            Some(BinarySizes {
                old_size: None,
                new_size: None
            })
        );
    }

    #[test]
    fn reads_blob_sizes_from_batch_check() {
        let output = format!("{A} blob 12288\n{B} blob 14\n");
        let sizes = parse_sizes(output.as_bytes());
        assert_eq!(sizes.get(A), Some(&12288));
        assert_eq!(sizes.get(B), Some(&14));
    }

    /// Patch output from its lines, each ending in `\n`.
    fn patch(lines: &[&str]) -> Vec<u8> {
        lines
            .iter()
            .flat_map(|l| [l.as_bytes(), b"\n"].concat())
            .collect()
    }

    #[test]
    fn splits_sections_and_marks_binary_and_header_only_ones() {
        let sections = parse_patch(&patch(&[
            "diff --git a/a.txt b/a.txt",
            "new file mode 100644",
            "index 0000000..1111111",
            "--- /dev/null",
            "+++ b/a.txt",
            "@@ -0,0 +1 @@",
            "+only line",
            r"\ No newline at end of file",
            "diff --git a/logo.png b/logo.png",
            "index 2222222..3333333 100644",
            "Binary files a/logo.png and b/logo.png differ",
            "diff --git a/run.sh b/run.sh",
            "old mode 100644",
            "new mode 100755",
        ]));
        assert_eq!(sections.len(), 3);
        assert_eq!(
            sections[0].hunks[0].lines,
            vec![line(LineKind::Added, None, Some(1), "only line")]
        );
        assert!(!sections[0].binary);
        assert!(sections[1].binary);
        assert!(sections[1].hunks.is_empty());
        assert_eq!(sections[2], PatchSection::default());
    }

    #[test]
    fn keeps_hunk_lines_that_look_like_headers_and_drops_crs() {
        let sections = parse_patch(&patch(&[
            "diff --git a/notes.md b/notes.md",
            "--- a/notes.md",
            "+++ b/notes.md",
            "@@ -1,2 +1,2 @@",
            "-diff --git a/x b/x",
            "+@@ -1 +1 @@",
            " \r",
        ]));
        assert_eq!(sections.len(), 1);
        assert_eq!(
            sections[0].hunks[0].lines,
            vec![
                line(LineKind::Removed, Some(1), None, "diff --git a/x b/x"),
                line(LineKind::Added, None, Some(1), "@@ -1 +1 @@"),
                line(LineKind::Context, Some(2), Some(2), ""),
            ]
        );
    }
}
