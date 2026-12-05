//! History rows from one `git log -z` with a custom format (spec §3, §14).

use serde::Serialize;

/// The `--format` handed to `git log` with [`ARGS`]: fields separated by NUL,
/// and `-z` ends each commit with NUL too. `--raw` then prints one entry per
/// changed file: a status field starting with `:` (after a newline for the
/// first), then its path, or old and new paths for a rename or copy, each
/// ended by NUL.
pub(crate) const FORMAT: &str = "--format=%H%x00%P%x00%an%x00%at%x00%s%x00%D";

/// The `git log` options of one history page besides the format, the page
/// bounds and the scope. The file count is against the first parent, a root
/// commit against nothing, renames counted once, whatever the user's config
/// says. `--raw` rather than `--shortstat`: counting files needs only the
/// trees, not the line counts, which made a page of git.git 4 times slower.
pub(crate) const ARGS: [&str; 8] = [
    "-z",
    "--decorate=full",
    "--no-show-signature",
    "--raw",
    "--no-abbrev",
    "--root",
    "--diff-merges=first-parent",
    "--find-renames",
];

/// [`ARGS`] without the file counts: no diff options at all, since
/// `--diff-merges` alone would print merges' patches.
pub(crate) const ARGS_WITHOUT_FILES: [&str; 3] = ["-z", "--decorate=full", "--no-show-signature"];

/// One history row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Commit {
    pub sha: String,
    pub subject: String,
    pub author_name: String,
    /// Author date, seconds since the Unix epoch.
    pub author_time: i64,
    /// Parent SHAs, first parent first; none for a root commit. The history
    /// list draws its graph from them (spec §14).
    pub parents: Vec<String>,
    /// Current branch first, then other local branches, remote branches and
    /// tags; never `HEAD` itself nor a remote's `HEAD`.
    pub refs: Vec<RefChip>,
    /// HEAD points to this commit, through a branch or detached.
    pub head: bool,
    /// Files changed, against the first parent for a merge.
    pub files: u32,
}

/// A ref pointing at a commit, shown as a chip on its row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RefChip {
    /// A local branch; `head` is true for the branch HEAD points to.
    #[serde(rename_all = "camelCase")]
    Local {
        name: String,
        head: bool,
    },
    Remote {
        name: String,
    },
    Tag {
        name: String,
    },
}

impl RefChip {
    /// Where the chip sorts on a row: the current branch, other local
    /// branches, remote branches, tags.
    fn rank(&self) -> u8 {
        match self {
            RefChip::Local { head: true, .. } => 0,
            RefChip::Local { head: false, .. } => 1,
            RefChip::Remote { .. } => 2,
            RefChip::Tag { .. } => 3,
        }
    }
}

/// `id` when it is a commit id (4 to 64 hex digits), so it can go to git
/// as a revision and never as an option.
pub(crate) fn commit_id(id: &str) -> Result<&str, crate::GitError> {
    if (4..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_hexdigit()) {
        Ok(id)
    } else {
        Err(crate::GitError::Failed(format!("Not a commit: {id}")))
    }
}

pub(crate) fn parse_log(output: &[u8]) -> Vec<Commit> {
    let text = String::from_utf8_lossy(output);
    let mut fields = text.split('\0').peekable();
    let mut commits: Vec<Commit> = Vec::new();
    while let Some(sha) = fields.next() {
        let (Some(parents), Some(author_name), Some(author_time), Some(subject), Some(refs)) = (
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
        ) else {
            break;
        };
        let mut files = 0;
        // Raw entries, read by position: a path may hold anything but NUL.
        while let Some(status) = fields.next_if(|field| field.trim_start().starts_with(':')) {
            let paths = match status.rsplit(' ').next() {
                Some(letter) if letter.starts_with(['R', 'C']) => 2,
                _ => 1,
            };
            for _ in 0..paths {
                fields.next();
            }
            files += 1;
        }
        commits.push(Commit {
            sha: sha.to_owned(),
            author_name: author_name.to_owned(),
            author_time: author_time.parse().unwrap_or(0),
            parents: parents.split_whitespace().map(str::to_owned).collect(),
            subject: subject.to_owned(),
            refs: parse_refs(refs),
            head: points_at_head(refs),
            files,
        });
    }
    commits
}

/// `%D` names HEAD: `HEAD -> refs/heads/main` on a branch, `HEAD` detached.
fn points_at_head(decorations: &str) -> bool {
    decorations
        .split(", ")
        .any(|decoration| decoration == "HEAD" || decoration.starts_with("HEAD -> "))
}

/// Parses `%D` printed with `--decorate=full`, e.g.
/// `HEAD -> refs/heads/main, refs/remotes/origin/main, tag: refs/tags/v1`,
/// into chips in row order.
pub(crate) fn parse_refs(decorations: &str) -> Vec<RefChip> {
    let mut chips: Vec<RefChip> = decorations
        .split(", ")
        .filter_map(|decoration| {
            let (head, full) = match decoration.strip_prefix("HEAD -> ") {
                Some(full) => (true, full),
                None => (false, decoration),
            };
            let full = full.strip_prefix("tag: ").unwrap_or(full);
            if let Some(name) = full.strip_prefix("refs/heads/") {
                Some(RefChip::Local {
                    name: name.to_owned(),
                    head,
                })
            } else if let Some(name) = full.strip_prefix("refs/remotes/") {
                (!name.ends_with("/HEAD")).then(|| RefChip::Remote {
                    name: name.to_owned(),
                })
            } else {
                full.strip_prefix("refs/tags/").map(|name| RefChip::Tag {
                    name: name.to_owned(),
                })
            }
        })
        .collect();
    chips.sort_by_key(RefChip::rank);
    chips
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `git log -z` output: the fields, each followed by NUL.
    fn log_output(fields: &[&str]) -> Vec<u8> {
        fields
            .iter()
            .flat_map(|f| [f.as_bytes(), b"\0"].concat())
            .collect()
    }

    #[test]
    fn parses_one_commit_without_refs() {
        let output = log_output(&[
            "0123456789abcdef0123456789abcdef01234567",
            "",
            "Ada Lovelace",
            "1700000000",
            "Add the engine",
            "",
        ]);
        assert_eq!(
            parse_log(&output),
            vec![Commit {
                sha: "0123456789abcdef0123456789abcdef01234567".into(),
                subject: "Add the engine".into(),
                author_name: "Ada Lovelace".into(),
                author_time: 1_700_000_000,
                parents: vec![],
                refs: vec![],
                head: false,
                files: 0,
            }]
        );
    }

    #[test]
    fn turns_full_decorations_into_ref_chips() {
        let output = log_output(&[
            "a",
            "",
            "A",
            "1",
            "s",
            "HEAD -> refs/heads/main, refs/heads/feature/x, refs/remotes/origin/main, \
             refs/remotes/origin/HEAD, tag: refs/tags/v1.0",
        ]);
        assert_eq!(
            parse_log(&output)[0].refs,
            vec![
                RefChip::Local {
                    name: "main".into(),
                    head: true
                },
                RefChip::Local {
                    name: "feature/x".into(),
                    head: false
                },
                RefChip::Remote {
                    name: "origin/main".into()
                },
                RefChip::Tag {
                    name: "v1.0".into()
                },
            ]
        );
    }

    #[test]
    fn detached_head_marks_no_branch() {
        let output = log_output(&["a", "", "A", "1", "s", "HEAD, refs/heads/main"]);
        assert_eq!(
            parse_log(&output)[0].refs,
            vec![RefChip::Local {
                name: "main".into(),
                head: false
            }]
        );
    }

    #[test]
    fn parses_several_commits() {
        let output = log_output(&[
            "a",
            "",
            "A",
            "1",
            "first",
            "",
            "b",
            "a",
            "B",
            "2",
            "second",
            "refs/heads/main",
        ]);
        let commits = parse_log(&output);
        assert_eq!(commits.len(), 2);
        assert_eq!(commits[1].subject, "second");
        assert_eq!(
            commits[1].refs,
            vec![RefChip::Local {
                name: "main".into(),
                head: false
            }]
        );
    }

    #[test]
    fn orders_chips_current_branch_then_local_remote_and_tags() {
        let refs = parse_refs(
            "tag: refs/tags/v1, refs/remotes/origin/main, refs/heads/b, \
             HEAD -> refs/heads/main, refs/heads/a",
        );
        let names: Vec<&str> = refs
            .iter()
            .map(|chip| match chip {
                RefChip::Local { name, .. } | RefChip::Remote { name } | RefChip::Tag { name } => {
                    name.as_str()
                }
            })
            .collect();
        assert_eq!(names, ["main", "b", "a", "origin/main", "v1"]);
    }

    #[test]
    fn never_shows_head_or_a_remote_head_as_a_chip() {
        assert!(parse_refs("HEAD, refs/remotes/origin/HEAD, refs/remotes/up/HEAD").is_empty());
    }

    #[test]
    fn marks_the_commit_head_points_to_attached_or_detached() {
        let attached = log_output(&["a", "", "A", "1", "s", "HEAD -> refs/heads/main"]);
        let detached = log_output(&["a", "", "A", "1", "s", "HEAD, refs/heads/main"]);
        let elsewhere = log_output(&["a", "", "A", "1", "s", "refs/remotes/origin/HEAD"]);
        assert!(parse_log(&attached)[0].head);
        assert!(parse_log(&detached)[0].head);
        assert!(!parse_log(&elsewhere)[0].head);
    }

    /// `git log -z --raw` output as git 2.49 prints it: each commit's fields
    /// end with NUL, then its raw entries follow, the first after a newline,
    /// each a NUL-ended status field and one path (two for a rename or copy).
    const RAW_LOG: &[u8] =
        b"m\x00o e\x00A\x001\x00Merge branch 'side'\x00HEAD -> refs/heads/main\x00\
\n:000000 100644 0000000 587be6b A\x00x\x00\
:000000 100644 0000000 975fbec A\x00y\x00\
e\x00\x00A\x001\x00empty\x00\x00\
r\x00\x00A\x001\x00rename\x00\x00\
\n:100644 100644 7898192 7898192 R100\x00a\x00b\x00\
c\x00\x00A\x001\x00copy and edit\x00\x00\
\n:100644 100644 7898192 1234567 C75\x00b\x00c\x00\
:100644 100644 7898192 1234567 M\x00:odd path\x00\
o\x00\x00A\x001\x00one\x00\x00\
\n:000000 100644 0000000 7898192 A\x00a\x00";

    #[test]
    fn counts_files_from_the_raw_entries() {
        let commits = parse_log(RAW_LOG);
        let counts: Vec<(&str, &str, u32)> = commits
            .iter()
            .map(|commit| (commit.sha.as_str(), commit.subject.as_str(), commit.files))
            .collect();
        assert_eq!(
            counts,
            [
                ("m", "Merge branch 'side'", 2),
                ("e", "empty", 0),
                ("r", "rename", 1),
                ("c", "copy and edit", 2),
                ("o", "one", 1)
            ]
        );
        assert!(commits[0].head);
    }

    #[test]
    fn reads_the_parents_in_order_none_for_a_root_commit() {
        let parents: Vec<Vec<String>> = parse_log(RAW_LOG)
            .into_iter()
            .map(|commit| commit.parents)
            .collect();
        assert_eq!(parents[0], ["o", "e"]);
        assert!(parents[1..].iter().all(Vec::is_empty));
        let one = log_output(&["b", "a", "B", "2", "s", ""]);
        assert_eq!(parse_log(&one)[0].parents, ["a"]);
    }
}
