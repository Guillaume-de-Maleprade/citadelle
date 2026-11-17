//! An operation in progress (spec §24): which one, read from git's marker
//! files; the conflict markers in a working file; and the commands behind
//! Continue, Abort and Skip.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// The five operations the window shows (spec §24.1). Bisect isn't one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum OperationKind {
    Merge,
    Rebase,
    CherryPick,
    Revert,
    Am,
}

impl OperationKind {
    /// The git subcommand that runs it, and takes `--continue`.
    pub fn subcommand(self) -> &'static str {
        match self {
            OperationKind::Merge => "merge",
            OperationKind::Rebase => "rebase",
            OperationKind::CherryPick => "cherry-pick",
            OperationKind::Revert => "revert",
            OperationKind::Am => "am",
        }
    }
}

/// "step 3 of 7".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Step {
    pub current: usize,
    pub total: usize,
}

/// The commit a rebase stopped at, for the commit box hint (spec §24.3).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StoppedAt {
    /// Abbreviated to 7 characters.
    pub sha: String,
    pub subject: String,
}

/// The operation in progress, as the banner shows it (spec §24.1, §24.2).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Operation {
    pub kind: OperationKind,
    /// The branch being merged in (merge) or rebased (rebase).
    pub branch: Option<String>,
    /// The branch merged into (merge) or rebased onto (rebase).
    pub onto: Option<String>,
    /// The commit picked or reverted, abbreviated to 7 characters.
    pub commit: Option<String>,
    pub step: Option<Step>,
    /// Skip is offered: a rebase, or a cherry-pick or revert sequence.
    pub can_skip: bool,
    /// `MERGE_MSG` without git's `#` comment lines; `None` without one, and
    /// for `git am`, whose Continue commits the patch's own message.
    pub message: Option<String>,
    pub stopped_at: Option<StoppedAt>,
}

/// A banner button (spec §24.3).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OperationStep {
    Continue,
    Abort,
    Skip,
}

/// A step ready to run: the `sh -c` command and the run's label. The message
/// file Continue commits with lives as long as this does.
#[derive(Debug)]
pub struct OperationRun {
    pub label: String,
    pub command: String,
    pub message_file: Option<tempfile::TempPath>,
}

/// The marker paths, from `git rev-parse --git-path` when the repo opens
/// (spec §24.1); after that, existence checks only.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Markers {
    pub merge_head: PathBuf,
    pub cherry_pick_head: PathBuf,
    pub revert_head: PathBuf,
    pub rebase_merge: PathBuf,
    pub rebase_apply: PathBuf,
    pub sequencer: PathBuf,
    pub merge_msg: PathBuf,
}

impl Markers {
    /// The `--git-path` names, in the order `from_lines` reads them.
    pub(crate) const NAMES: [&'static str; 7] = [
        "MERGE_HEAD",
        "CHERRY_PICK_HEAD",
        "REVERT_HEAD",
        "rebase-merge",
        "rebase-apply",
        "sequencer",
        "MERGE_MSG",
    ];

    pub(crate) fn from_lines(mut next: impl FnMut() -> Option<String>) -> Option<Markers> {
        let mut path = || next().map(PathBuf::from);
        Some(Markers {
            merge_head: path()?,
            cherry_pick_head: path()?,
            revert_head: path()?,
            rebase_merge: path()?,
            rebase_apply: path()?,
            sequencer: path()?,
            merge_msg: path()?,
        })
    }

    /// Which operation the markers show, without reading anything more.
    pub(crate) fn kind(&self) -> Option<OperationKind> {
        if self.rebase_merge.is_dir() {
            return Some(OperationKind::Rebase);
        }
        if self.rebase_apply.is_dir() {
            return Some(if self.rebase_apply.join("applying").exists() {
                OperationKind::Am
            } else {
                OperationKind::Rebase
            });
        }
        if self.merge_head.is_file() {
            return Some(OperationKind::Merge);
        }
        if self.cherry_pick_head.is_file() {
            return Some(OperationKind::CherryPick);
        }
        if self.revert_head.is_file() {
            return Some(OperationKind::Revert);
        }
        // A sequence between two commits: its todo says which.
        let todo = read(&self.sequencer.join("todo"))?;
        match todo_items(&todo).next()? {
            "revert" | "r" => Some(OperationKind::Revert),
            _ => Some(OperationKind::CherryPick),
        }
    }

    /// The folder holding a rebase's or `git am`'s state.
    pub(crate) fn rebase_dir(&self) -> &Path {
        if self.rebase_merge.is_dir() {
            &self.rebase_merge
        } else {
            &self.rebase_apply
        }
    }

    /// Paths that still exist while the operation goes on once its pending
    /// commit is made: a merge or a single pick ends with the commit.
    fn still_going(&self, kind: OperationKind) -> Vec<&Path> {
        match kind {
            OperationKind::Merge => vec![&self.merge_head],
            OperationKind::Rebase | OperationKind::Am => {
                vec![&self.rebase_merge, &self.rebase_apply]
            }
            OperationKind::CherryPick | OperationKind::Revert => vec![&self.sequencer],
        }
    }
}

/// A file's trimmed text, `None` when it can't be read.
pub(crate) fn read(path: &Path) -> Option<String> {
    std::fs::read_to_string(path)
        .ok()
        .map(|text| text.trim().to_owned())
}

/// The commands of a sequencer todo, skipping comments and blank lines.
pub(crate) fn todo_items(todo: &str) -> impl Iterator<Item = &str> {
    todo.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .filter_map(|line| line.split_whitespace().next())
}

/// A commit message file without git's `#` comment lines (the `# Conflicts:`
/// block), and without the blank lines that leaves at the end.
pub fn strip_comments(message: &str) -> String {
    message
        .lines()
        .filter(|line| !line.starts_with('#'))
        .collect::<Vec<_>>()
        .join("\n")
        .trim_end()
        .to_owned()
}

/// Whether a line is a conflict marker git writes.
fn is_marker(line: &str) -> bool {
    let line = line.strip_suffix('\r').unwrap_or(line);
    let Some(first) = line.chars().next() else {
        return false;
    };
    if !matches!(first, '<' | '>' | '|' | '=') {
        return false;
    }
    let run = line.chars().take_while(|c| *c == first).count();
    let rest = &line[run..]; // Marker characters are ASCII.
    run >= 7 && (rest.is_empty() || (first != '=' && rest.starts_with(' ')))
}

/// How many conflicts a working file still has: its `<<<<<<<` lines.
pub fn count_conflicts(content: &str) -> usize {
    let openings = content
        .lines()
        .filter(|line| is_marker(line) && line.starts_with('<'))
        .count();
    // A partially removed block is still unresolved. Only show "markers
    // gone" once every marker has been removed, including separators.
    openings.max(usize::from(first_marker(content).is_some()))
}

/// The 1-based line of the first conflict marker left, if any.
pub fn first_marker(content: &str) -> Option<usize> {
    content.lines().position(is_marker).map(|index| index + 1)
}

/// A path quoted for `sh -c`.
fn quote(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    format!("'{}'", text.replace('\'', r"'\''"))
}

/// The `sh -c` command for a step (spec §24.3). Continue with `commit_file`
/// first commits the staged changes with it, then continues only while the
/// operation is still going (the commit ends a merge or a single pick).
pub(crate) fn step_command(
    kind: OperationKind,
    step: OperationStep,
    markers: &Markers,
    commit_file: Option<&Path>,
) -> String {
    let op = kind.subcommand();
    match step {
        OperationStep::Abort => format!("git {op} --abort"),
        OperationStep::Skip => format!("git {op} --skip"),
        OperationStep::Continue => {
            let carry_on = format!("GIT_EDITOR=true git {op} --continue");
            let Some(file) = commit_file else {
                return carry_on;
            };
            let going = markers
                .still_going(kind)
                .iter()
                .map(|path| format!("test -e {}", quote(path)))
                .collect::<Vec<_>>()
                .join(" || ");
            format!(
                "git commit --quiet -F {} && {{ {going} || exit 0; }} && {carry_on}",
                quote(file)
            )
        }
    }
}

/// The run's label: "Continue rebase", "Abort merge", "Skip commit".
pub(crate) fn step_label(kind: OperationKind, step: OperationStep) -> String {
    let noun = match kind {
        OperationKind::Am => "git am",
        other => other.subcommand(),
    };
    match step {
        OperationStep::Continue => format!("Continue {noun}"),
        OperationStep::Abort => format!("Abort {noun}"),
        OperationStep::Skip => "Skip commit".to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_merge_message_loses_its_conflicts_block() {
        assert_eq!(
            strip_comments("Merge branch 'feature'\n\n# Conflicts:\n#\tf\n"),
            "Merge branch 'feature'"
        );
    }

    #[test]
    fn a_message_keeps_its_body_and_hashes_inside_lines() {
        assert_eq!(
            strip_comments("Fix #12\n\nBody line\n# comment\nmore\n"),
            "Fix #12\n\nBody line\nmore"
        );
    }

    #[test]
    fn conflicts_count_their_opening_markers() {
        let text = "a\n<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> feature\nb\n<<<<<<< HEAD\r\n\
                    p\r\n||||||| base\r\nq\r\n=======\r\nr\r\n>>>>>>> feature\r\n";
        assert_eq!(count_conflicts(text), 2);
        assert_eq!(first_marker(text), Some(2));
    }

    #[test]
    fn short_runs_and_ordinary_text_are_not_markers() {
        let text = "Title\n======\n<<<<<<\n>>>>>>>x\n";
        assert_eq!(count_conflicts(text), 0);
        assert_eq!(first_marker(text), None);
    }

    #[test]
    fn a_lone_separator_still_counts_as_a_marker_left() {
        assert_eq!(first_marker("a\n=======\nb\n"), Some(2));
    }

    #[test]
    fn continue_without_a_commit_only_continues() {
        assert_eq!(
            step_command(
                OperationKind::Am,
                OperationStep::Continue,
                &Markers::default(),
                None
            ),
            "GIT_EDITOR=true git am --continue"
        );
    }

    #[test]
    fn continue_with_a_commit_continues_only_while_the_merge_goes_on() {
        let markers = Markers {
            merge_head: PathBuf::from(r"C:\code\it's\.git\MERGE_HEAD"),
            ..Markers::default()
        };
        assert_eq!(
            step_command(
                OperationKind::Merge,
                OperationStep::Continue,
                &markers,
                Some(Path::new(r"C:\Temp\msg.txt"))
            ),
            "git commit --quiet -F 'C:/Temp/msg.txt' && \
             { test -e 'C:/code/it'\\''s/.git/MERGE_HEAD' || exit 0; } && \
             GIT_EDITOR=true git merge --continue"
        );
    }

    #[test]
    fn abort_and_skip_are_plain_git_calls() {
        let markers = Markers::default();
        assert_eq!(
            step_command(
                OperationKind::CherryPick,
                OperationStep::Skip,
                &markers,
                None
            ),
            "git cherry-pick --skip"
        );
        assert_eq!(
            step_command(OperationKind::Rebase, OperationStep::Abort, &markers, None),
            "git rebase --abort"
        );
    }

    #[test]
    fn labels_name_the_operation() {
        assert_eq!(
            step_label(OperationKind::Rebase, OperationStep::Continue),
            "Continue rebase"
        );
        assert_eq!(
            step_label(OperationKind::Am, OperationStep::Abort),
            "Abort git am"
        );
        assert_eq!(
            step_label(OperationKind::Revert, OperationStep::Skip),
            "Skip commit"
        );
    }
}
