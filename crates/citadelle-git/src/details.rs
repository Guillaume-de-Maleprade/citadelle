//! The commit details pane's header, from `git show -s -z` (spec §15).

use serde::Serialize;

use crate::diff::FileDiff;
use crate::log::RefChip;

/// The `--format` handed to `git show -s -z --decorate=full`: NUL-separated
/// fields, the full message last since it may hold anything but NUL.
pub(crate) const FORMAT: &str =
    "--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%cn%x00%ce%x00%ct%x00%D%x00%s%x00%B";
const FIELDS: usize = 11;

/// One commit, as the commit details pane shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetails {
    pub sha: String,
    /// Parent SHAs in order; the first parent first.
    pub parents: Vec<String>,
    pub subject: String,
    /// The full message, subject included, without trailing blank lines.
    pub message: String,
    pub author: Signature,
    pub committer: Signature,
    pub refs: Vec<RefChip>,
    /// The changed files, against the first parent (or nothing, for a root commit).
    pub files: Vec<FileDiff>,
}

/// Who authored or committed, and when.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Signature {
    pub name: String,
    pub email: String,
    /// Seconds since the Unix epoch.
    pub time: i64,
}

/// The header fields of one commit; its files are filled in later.
pub(crate) fn parse_header(output: &[u8]) -> Option<CommitDetails> {
    let text = String::from_utf8_lossy(output);
    let fields: Vec<&str> = text.splitn(FIELDS, '\0').collect();
    let [
        sha,
        parents,
        author_name,
        author_email,
        author_time,
        committer_name,
        committer_email,
        committer_time,
        refs,
        subject,
        message,
    ] = fields[..]
    else {
        return None;
    };
    Some(CommitDetails {
        sha: sha.to_owned(),
        parents: parents.split_whitespace().map(str::to_owned).collect(),
        subject: subject.to_owned(),
        message: message.trim_end_matches(['\0', '\n', '\r']).to_owned(),
        author: Signature {
            name: author_name.to_owned(),
            email: author_email.to_owned(),
            time: author_time.parse().unwrap_or(0),
        },
        committer: Signature {
            name: committer_name.to_owned(),
            email: committer_email.to_owned(),
            time: committer_time.parse().unwrap_or(0),
        },
        refs: crate::log::parse_refs(refs),
        files: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `git show -s -z` output: the fields, each followed by NUL.
    fn show_output(fields: &[&str]) -> Vec<u8> {
        fields
            .iter()
            .flat_map(|f| [f.as_bytes(), b"\0"].concat())
            .collect()
    }

    #[test]
    fn reads_the_header_of_a_merge_commit() {
        let output = show_output(&[
            "abc",
            "p1 p2",
            "Ada",
            "ada@example.com",
            "1700000000",
            "Bob",
            "bob@example.com",
            "1700000100",
            "HEAD -> refs/heads/main, tag: refs/tags/v1",
            "Merge feature",
            "Merge feature\n\nWith a body.\n\n",
        ]);
        assert_eq!(
            parse_header(&output),
            Some(CommitDetails {
                sha: "abc".into(),
                parents: vec!["p1".into(), "p2".into()],
                subject: "Merge feature".into(),
                message: "Merge feature\n\nWith a body.".into(),
                author: Signature {
                    name: "Ada".into(),
                    email: "ada@example.com".into(),
                    time: 1_700_000_000,
                },
                committer: Signature {
                    name: "Bob".into(),
                    email: "bob@example.com".into(),
                    time: 1_700_000_100,
                },
                refs: vec![
                    RefChip::Local {
                        name: "main".into(),
                        head: true
                    },
                    RefChip::Tag { name: "v1".into() },
                ],
                files: vec![],
            })
        );
    }

    #[test]
    fn a_root_commit_has_no_parents() {
        let output = show_output(&[
            "abc", "", "A", "a@x", "1", "A", "a@x", "1", "", "first", "first\n",
        ]);
        let details = parse_header(&output).unwrap();
        assert!(details.parents.is_empty());
        assert!(details.refs.is_empty());
    }
}
