//! Hunk and line patches for staging and unstaging (spec §3, §16.2), built
//! from git's own diff output as raw bytes so CRLF and odd bytes survive.

/// One file section of a `git diff` patch, kept as raw bytes.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub(crate) struct RawFilePatch {
    /// Set when git printed `new file mode <mode>`: the file is new in the target.
    pub new_file_mode: Option<String>,
    /// Set when git printed `deleted file mode <mode>`.
    pub deleted_file_mode: Option<String>,
    pub hunks: Vec<RawHunk>,
}

/// One hunk, with its ranges read from the `@@` line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RawHunk {
    pub old: (u32, u32),
    pub new: (u32, u32),
    /// What follows the closing `@@`, line ending included (the function
    /// context git prints).
    pub tail: Vec<u8>,
    pub lines: Vec<RawLine>,
}

/// One `+`, `-` or space line, prefix and line ending included.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RawLine {
    pub bytes: Vec<u8>,
    /// The `\ No newline at end of file` line that follows it, if any.
    pub no_newline: Option<Vec<u8>>,
}

/// A hunk to move, by its index in the file, with the lines picked in it
/// (indexes into its lines); `None` takes the whole hunk.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Pick {
    pub hunk: usize,
    pub lines: Option<Vec<usize>>,
}

impl Pick {
    #[cfg(test)]
    pub fn whole(hunk: usize) -> Pick {
        Pick { hunk, lines: None }
    }

    #[cfg(test)]
    pub fn lines(hunk: usize, lines: &[usize]) -> Pick {
        Pick {
            hunk,
            lines: Some(lines.to_vec()),
        }
    }
}

/// Which way the patch moves changes: `Stage` applies it to the index as is,
/// `Unstage` applies it with `--reverse`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Direction {
    Stage,
    Unstage,
}

/// Splits `git diff -p` output into its file sections, as raw bytes. A
/// combined (`diff --cc`) section, printed for a conflicted file, starts a
/// section with no hunks, so sections stay one per file.
pub(crate) fn parse_raw_patch(output: &[u8]) -> Vec<RawFilePatch> {
    let mut files: Vec<RawFilePatch> = Vec::new();
    let mut due = (0u32, 0u32);
    for line in output.split_inclusive(|&byte| byte == b'\n') {
        // "\ No newline at end of file" belongs to the line before it.
        if line.first() == Some(&b'\\') {
            if let Some(last) = files
                .last_mut()
                .and_then(|file| file.hunks.last_mut())
                .and_then(|hunk| hunk.lines.last_mut())
            {
                last.no_newline = Some(line.to_vec());
            }
            continue;
        }
        if due != (0, 0) {
            let Some(hunk) = files.last_mut().and_then(|file| file.hunks.last_mut()) else {
                break;
            };
            match line.first() {
                Some(b'+') => due.1 = due.1.saturating_sub(1),
                Some(b'-') => due.0 = due.0.saturating_sub(1),
                _ => {
                    due.0 = due.0.saturating_sub(1);
                    due.1 = due.1.saturating_sub(1);
                }
            }
            hunk.lines.push(RawLine {
                bytes: line.to_vec(),
                no_newline: None,
            });
            continue;
        }
        if line.starts_with(b"diff --git ") || line.starts_with(b"diff --cc ") {
            files.push(RawFilePatch::default());
            continue;
        }
        let Some(file) = files.last_mut() else {
            continue;
        };
        let text = String::from_utf8_lossy(line);
        let text = text.trim_end_matches(['\n', '\r']);
        if let Some(mode) = text.strip_prefix("new file mode ") {
            file.new_file_mode = Some(mode.to_owned());
        } else if let Some(mode) = text.strip_prefix("deleted file mode ") {
            file.deleted_file_mode = Some(mode.to_owned());
        } else if let Some((old, new, tail)) = parse_hunk_line(line) {
            due = (old.1, new.1);
            file.hunks.push(RawHunk {
                old,
                new,
                tail,
                lines: Vec::new(),
            });
        }
    }
    files
}

/// A hunk range: its first line and its line count.
type Range = (u32, u32);

/// `@@ -a,b +c,d @@<tail>` into its ranges and tail; a missing count is 1.
fn parse_hunk_line(line: &[u8]) -> Option<(Range, Range, Vec<u8>)> {
    let rest = line.strip_prefix(b"@@ -")?;
    let close = rest.windows(3).position(|w| w == b" @@")?;
    let ranges = std::str::from_utf8(&rest[..close]).ok()?;
    let tail = rest[close + 3..].to_vec();
    let (old, new) = ranges.split_once(" +")?;
    let range = |range: &str| -> Option<Range> {
        match range.split_once(',') {
            Some((start, count)) => Some((start.parse().ok()?, count.parse().ok()?)),
            None => Some((range.parse().ok()?, 1)),
        }
    };
    Some((range(old)?, range(new)?, tail))
}

/// The patch that moves the picked hunks and lines of `file` (at `path`) in
/// `direction`, for `git apply --cached` (plus `--reverse` to unstage).
///
/// Lines not picked: to stage, unpicked `+` lines are dropped and unpicked
/// `-` lines become context (spec §3); to unstage, the mirror image, since the
/// patch is applied in reverse. Hunk headers are recomputed.
pub(crate) fn build_patch(
    path: &str,
    file: &RawFilePatch,
    picks: &[Pick],
    direction: Direction,
) -> Vec<u8> {
    let whole = picks.len() == file.hunks.len() && picks.iter().all(|pick| pick.lines.is_none());
    let a = quote(&format!("a/{path}"));
    let b = quote(&format!("b/{path}"));
    let mut patch = format!("diff --git {a} {b}\n").into_bytes();
    let header = match (&file.new_file_mode, &file.deleted_file_mode) {
        // Staging into an index that lacks the file must create it; so must
        // unstaging lines of a staged deletion (the reverse patch).
        (Some(mode), _) if whole || direction == Direction::Stage => {
            format!("new file mode {mode}\n--- /dev/null\n+++ {b}\n")
        }
        (_, Some(mode)) if whole || direction == Direction::Unstage => {
            format!("deleted file mode {mode}\n--- {a}\n+++ /dev/null\n")
        }
        _ => format!("--- {a}\n+++ {b}\n"),
    };
    patch.extend_from_slice(header.as_bytes());
    // How far the new side has moved from the old one in this patch so far.
    let mut delta: i64 = 0;
    for pick in picks {
        let Some(hunk) = file.hunks.get(pick.hunk) else {
            continue;
        };
        let picked = |index: usize| {
            pick.lines
                .as_ref()
                .is_none_or(|lines| lines.contains(&index))
        };
        let mut body = Vec::new();
        let (mut old_count, mut new_count, mut changes) = (0u32, 0u32, 0usize);
        for (index, line) in hunk.lines.iter().enumerate() {
            let prefix = line.bytes.first().copied().unwrap_or(b' ');
            let kept = match (prefix, picked(index), direction) {
                (b'+' | b'-', true, _) => Some(prefix),
                (b'+', false, Direction::Stage) | (b'-', false, Direction::Unstage) => None,
                _ => Some(b' '),
            };
            let Some(kept) = kept else {
                continue;
            };
            match kept {
                b'+' => new_count += 1,
                b'-' => old_count += 1,
                _ => {
                    old_count += 1;
                    new_count += 1;
                }
            }
            if kept != b' ' {
                changes += 1;
            }
            body.push(kept);
            body.extend_from_slice(line.bytes.get(1..).unwrap_or_default());
            if let Some(marker) = &line.no_newline {
                body.extend_from_slice(marker);
            }
        }
        if changes == 0 {
            continue;
        }
        let before = |(start, count): (u32, u32)| {
            i64::from(if count > 0 {
                start.saturating_sub(1)
            } else {
                start
            })
        };
        let (old_before, new_before) = match direction {
            Direction::Stage => {
                let old = before(hunk.old);
                (old, old + delta)
            }
            Direction::Unstage => {
                let new = before(hunk.new);
                (new - delta, new)
            }
        };
        let start = |before: i64, count: u32| if count > 0 { before + 1 } else { before };
        patch.extend_from_slice(
            format!(
                "@@ -{},{old_count} +{},{new_count} @@",
                start(old_before, old_count),
                start(new_before, new_count)
            )
            .as_bytes(),
        );
        patch.extend_from_slice(&hunk.tail);
        patch.extend_from_slice(&body);
        delta += i64::from(new_count) - i64::from(old_count);
    }
    patch
}

/// A path as git writes it in a patch header: C-quoted when it holds a
/// quote, a backslash, a control character or a non-ASCII byte.
fn quote(path: &str) -> String {
    let plain = path
        .bytes()
        .all(|byte| byte.is_ascii() && !byte.is_ascii_control() && byte != b'"' && byte != b'\\');
    if plain {
        return path.to_owned();
    }
    let mut quoted = String::from("\"");
    for byte in path.bytes() {
        match byte {
            b'"' => quoted.push_str("\\\""),
            b'\\' => quoted.push_str("\\\\"),
            b'\t' => quoted.push_str("\\t"),
            b'\n' => quoted.push_str("\\n"),
            b' '..=b'~' => quoted.push(char::from(byte)),
            _ => quoted.push_str(&format!("\\{byte:03o}")),
        }
    }
    quoted.push('"');
    quoted
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Patch output from its lines, each ending in `\n`.
    fn bytes(lines: &[&str]) -> Vec<u8> {
        lines
            .iter()
            .flat_map(|l| [l.as_bytes(), b"\n"].concat())
            .collect()
    }

    #[test]
    fn a_whole_hunk_keeps_its_lines_byte_for_byte() {
        let diff = b"diff --git a/a.txt b/a.txt\n\
                     index 1111111..2222222 100644\n\
                     --- a/a.txt\n\
                     +++ b/a.txt\n\
                     @@ -1,3 +1,3 @@ fn x\n \
                     one\r\n\
                     -two\r\n\
                     +TWO\r\n \
                     three\r\n";
        let file = &parse_raw_patch(diff)[0];

        let patch = build_patch("a.txt", file, &[Pick::whole(0)], Direction::Stage);

        assert_eq!(
            String::from_utf8(patch).unwrap(),
            "diff --git a/a.txt b/a.txt\n\
             --- a/a.txt\n\
             +++ b/a.txt\n\
             @@ -1,3 +1,3 @@ fn x\n \
             one\r\n\
             -two\r\n\
             +TWO\r\n \
             three\r\n"
        );
    }

    const TWO_HUNKS: &[&str] = &[
        "diff --git a/a.txt b/a.txt",
        "--- a/a.txt",
        "+++ b/a.txt",
        "@@ -2,4 +2,4 @@",
        " b",
        "-c",
        "-d",
        "+C",
        "+D",
        " e",
        "@@ -20,2 +20,3 @@ tail",
        " t",
        "-u",
        "+U",
        "+V",
    ];

    fn build(lines: &[&str], picks: &[Pick], direction: Direction) -> String {
        let files = parse_raw_patch(&bytes(lines));
        String::from_utf8(build_patch("a.txt", &files[0], picks, direction)).unwrap()
    }

    #[test]
    fn staging_lines_drops_unpicked_additions_and_keeps_unpicked_removals() {
        // Pick "-c" and "+C": "-d" becomes context, "+D" goes.
        let patch = build(TWO_HUNKS, &[Pick::lines(0, &[1, 3])], Direction::Stage);

        assert_eq!(
            patch,
            "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n\
             @@ -2,4 +2,4 @@\n b\n-c\n d\n+C\n e\n"
        );
    }

    #[test]
    fn unstaging_lines_is_the_mirror_image() {
        // Pick "-c" only: in reverse, "-d" goes and "+C", "+D" become context.
        let patch = build(TWO_HUNKS, &[Pick::lines(0, &[1])], Direction::Unstage);

        assert_eq!(
            patch,
            "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n\
             @@ -2,5 +2,4 @@\n b\n-c\n C\n D\n e\n"
        );
    }

    #[test]
    fn later_hunks_shift_by_what_earlier_picked_hunks_change() {
        // First hunk: pick "+C" only (one line added, nothing removed).
        let staged = build(
            TWO_HUNKS,
            &[Pick::lines(0, &[3]), Pick::whole(1)],
            Direction::Stage,
        );
        assert!(staged.contains("@@ -2,4 +2,5 @@\n b\n c\n d\n+C\n e\n"));
        assert!(staged.contains("@@ -20,2 +21,3 @@ tail\n t\n-u\n+U\n+V\n"));

        // Unstaging keeps the new side's numbers and moves the old side.
        let unstaged = build(
            TWO_HUNKS,
            &[Pick::lines(0, &[3]), Pick::whole(1)],
            Direction::Unstage,
        );
        assert!(unstaged.contains("@@ -2,3 +2,4 @@\n b\n+C\n D\n e\n"));
        assert!(unstaged.contains("@@ -19,2 +20,3 @@ tail\n"));
    }

    #[test]
    fn a_hunk_left_with_no_change_is_left_out() {
        let patch = build(
            TWO_HUNKS,
            &[Pick::lines(0, &[]), Pick::whole(1)],
            Direction::Stage,
        );

        assert!(!patch.contains("@@ -2,"));
        assert!(patch.contains("@@ -20,2 +20,3 @@ tail\n"));
    }

    const NEW_FILE: &[&str] = &[
        "diff --git a/n.txt b/n.txt",
        "new file mode 100755",
        "index 0000000..1111111",
        "--- /dev/null",
        "+++ b/n.txt",
        "@@ -0,0 +1,3 @@",
        "+x",
        "+y",
        "+z",
        r"\ No newline at end of file",
    ];

    #[test]
    fn staging_lines_of_a_new_file_creates_it_with_those_lines() {
        let patch = build(NEW_FILE, &[Pick::lines(0, &[0, 2])], Direction::Stage);

        assert_eq!(
            patch,
            "diff --git a/a.txt b/a.txt\nnew file mode 100755\n--- /dev/null\n+++ b/a.txt\n\
             @@ -0,0 +1,2 @@\n+x\n+z\n\\ No newline at end of file\n"
        );
    }

    #[test]
    fn unstaging_lines_of_a_new_file_keeps_it_in_the_index() {
        let patch = build(NEW_FILE, &[Pick::lines(0, &[1])], Direction::Unstage);

        assert_eq!(
            patch,
            "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n\
             @@ -1,2 +1,3 @@\n x\n+y\n z\n\\ No newline at end of file\n"
        );
    }

    #[test]
    fn quotes_paths_the_way_git_does() {
        assert_eq!(quote("a/plain name.txt"), "a/plain name.txt");
        assert_eq!(quote("a/ün\"i\\.txt"), "\"a/\\303\\274n\\\"i\\\\.txt\"");
    }
}
