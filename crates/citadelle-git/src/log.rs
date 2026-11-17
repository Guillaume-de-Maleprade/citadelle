//! History rows from one `git log -z` with a custom format (spec §3, §14).

use serde::Serialize;

/// The `--format` handed to `git log -z --decorate=full`: fields separated by
/// NUL, and `-z` separates commits by NUL too, so the output is a flat run of
/// NUL-separated fields, [`FIELDS`] per commit.
pub(crate) const FORMAT: &str = "--format=%H%x00%an%x00%at%x00%s%x00%D";
const FIELDS: usize = 5;

/// One history row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Commit {
    pub sha: String,
    pub subject: String,
    pub author_name: String,
    /// Author date, seconds since the Unix epoch.
    pub author_time: i64,
    pub refs: Vec<RefChip>,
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

pub(crate) fn parse_log(output: &[u8]) -> Vec<Commit> {
    let text = String::from_utf8_lossy(output);
    let fields: Vec<&str> = text.split('\0').collect();
    let (commits, _) = fields.as_chunks::<FIELDS>();
    commits
        .iter()
        .map(|[sha, author_name, author_time, subject, refs]| Commit {
            sha: (*sha).to_owned(),
            author_name: (*author_name).to_owned(),
            author_time: author_time.parse().unwrap_or(0),
            subject: (*subject).to_owned(),
            refs: parse_refs(refs),
        })
        .collect()
}

/// Parses `%D` printed with `--decorate=full`, e.g.
/// `HEAD -> refs/heads/main, refs/remotes/origin/main, tag: refs/tags/v1`.
pub(crate) fn parse_refs(decorations: &str) -> Vec<RefChip> {
    decorations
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
        .collect()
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
                refs: vec![],
            }]
        );
    }

    #[test]
    fn turns_full_decorations_into_ref_chips() {
        let output = log_output(&[
            "a",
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
        let output = log_output(&["a", "A", "1", "s", "HEAD, refs/heads/main"]);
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
            "A",
            "1",
            "first",
            "",
            "b",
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
}
