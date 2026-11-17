//! Working-directory counts from `git status --porcelain=v1 -z` (spec §14, §16.1).

use serde::Serialize;

/// The arguments for the status read: every untracked file listed on its own,
/// as the Unstaged zone lists them (spec §16.1). `--no-optional-locks` keeps a
/// read from taking the index lock a user's own git command may need.
pub(crate) const ARGS: [&str; 5] = [
    "--no-optional-locks",
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
];

/// The counts on the working-directory row: "3 unstaged · 1 staged".
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkingDirCounts {
    /// Files in the Unstaged zone: working-tree changes, untracked and
    /// conflicted files.
    pub unstaged: usize,
    /// Files in the Staged zone.
    pub staged: usize,
}

/// Counts files per zone. Each entry is `XY path` then NUL; a rename or copy
/// in the index (`R`/`C` in X) is followed by its original path and NUL.
pub(crate) fn parse_status(output: &[u8]) -> WorkingDirCounts {
    let text = String::from_utf8_lossy(output);
    let mut entries = text.split('\0').filter(|entry| !entry.is_empty());
    let mut counts = WorkingDirCounts::default();
    while let Some(entry) = entries.next() {
        let mut codes = entry.chars();
        let (Some(x), Some(y)) = (codes.next(), codes.next()) else {
            continue;
        };
        if matches!(x, 'R' | 'C') {
            entries.next();
        }
        if is_conflicted(x, y) {
            counts.unstaged += 1;
            continue;
        }
        if !matches!(x, ' ' | '?' | '!') {
            counts.staged += 1;
        }
        if y != ' ' && y != '!' {
            counts.unstaged += 1;
        }
    }
    counts
}

/// The unmerged pairs git prints during a conflict.
fn is_conflicted(x: char, y: char) -> bool {
    x == 'U' || y == 'U' || (x, y) == ('A', 'A') || (x, y) == ('D', 'D')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn counts(unstaged: usize, staged: usize) -> WorkingDirCounts {
        WorkingDirCounts { unstaged, staged }
    }

    #[test]
    fn empty_output_means_no_changes() {
        assert_eq!(parse_status(b""), counts(0, 0));
    }

    #[test]
    fn counts_each_side_of_a_split_file() {
        assert_eq!(
            parse_status(b" M a.txt\0M  b.txt\0MM c.txt\0?? d e.txt\0"),
            counts(3, 2)
        );
    }

    #[test]
    fn a_rename_skips_its_original_path() {
        assert_eq!(parse_status(b"R  new.txt\0old.txt\0"), counts(0, 1));
        assert_eq!(parse_status(b"RM new.txt\0old.txt\0"), counts(1, 1));
    }

    #[test]
    fn conflicted_files_count_as_unstaged_only() {
        assert_eq!(
            parse_status(b"UU a.txt\0AA b.txt\0DD c.txt\0UD d.txt\0"),
            counts(4, 0)
        );
    }
}
