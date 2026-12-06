//! Where HEAD points (spec §18.1), read from the HEAD file when it tells,
//! else from git.

use std::path::Path;

use crate::process::{git, output, run};
use crate::{GitError, HeadState, Repo};

impl Repo {
    /// The current branch (`${head}`), `None` when HEAD is detached. An unborn
    /// branch (no commit yet) still has its name.
    pub fn head(&self) -> Result<Option<String>, GitError> {
        // The HEAD file answers without a git process in the usual cases;
        // a symlinked HEAD (`core.preferSymlinkRefs`) is left to git.
        let file = Path::new(&self.git_dir).join("HEAD");
        let plain = std::fs::symlink_metadata(&file).is_ok_and(|meta| meta.is_file());
        if let Some(head) = plain
            .then(|| std::fs::read_to_string(&file).ok())
            .flatten()
            .and_then(|text| head_from_file(&text))
            .filter(|head| {
                head.as_deref()
                    .is_none_or(|name| !self.symbolic_branch(name))
            })
        {
            return Ok(head);
        }
        let output = output(git(self.root.as_ref()).args(["symbolic-ref", "--quiet", "HEAD"]))?;
        let full_name = String::from_utf8_lossy(&output.stdout);
        let name = full_name
            .trim()
            .strip_prefix("refs/heads/")
            .unwrap_or("")
            .to_owned();
        Ok((output.status.success() && !name.is_empty()).then_some(name))
    }

    /// Whether the loose ref of branch `name` is itself symbolic (a
    /// `ref:` file or a symlink): HEAD then names an alias, and only git
    /// follows the chain to the branch it ends on.
    fn symbolic_branch(&self, name: &str) -> bool {
        let file = Path::new(&self.common_dir).join("refs/heads").join(name);
        match std::fs::symlink_metadata(&file) {
            Ok(meta) if meta.is_symlink() => true,
            Ok(_) => std::fs::read(&file).is_ok_and(|bytes| bytes.starts_with(b"ref:")),
            Err(_) => false,
        }
    }

    /// What the branch switcher shows (spec §18.1): the current branch, or
    /// the commit a detached HEAD is at, abbreviated to 7 characters.
    pub fn head_state(&self) -> Result<HeadState, GitError> {
        if let Some(name) = self.head()? {
            return Ok(HeadState::Branch { name });
        }
        let output = run(git(self.root.as_ref()).args(["rev-parse", "--short=7", "HEAD"]))?;
        Ok(HeadState::Detached {
            sha: String::from_utf8_lossy(&output).trim().to_owned(),
        })
    }
}

/// What `git symbolic-ref --quiet HEAD` would give for a HEAD file holding
/// `text`, when the file alone tells: a local branch (`ref: refs/heads/x`)
/// or a detached commit id. `None` for anything else (another ref, the
/// reftable placeholder), left to git.
fn head_from_file(text: &str) -> Option<Option<String>> {
    let text = text.trim_end();
    if let Some(name) = text.strip_prefix("ref: refs/heads/") {
        let plain = !name.is_empty() && name != ".invalid" && !name.contains(char::is_whitespace);
        return plain.then(|| Some(name.to_owned()));
    }
    let detached = matches!(text.len(), 40 | 64) && text.bytes().all(|b| b.is_ascii_hexdigit());
    detached.then_some(None)
}

#[cfg(test)]
mod head_file_tests {
    use super::head_from_file;

    #[test]
    fn a_branch_is_read_from_the_head_file() {
        assert_eq!(
            head_from_file("ref: refs/heads/feat/x\n"),
            Some(Some("feat/x".into()))
        );
    }

    #[test]
    fn a_commit_id_is_a_detached_head() {
        assert_eq!(head_from_file(&format!("{}\n", "a".repeat(40))), Some(None));
        assert_eq!(head_from_file(&"b".repeat(64)), Some(None));
    }

    #[test]
    fn anything_else_is_left_to_git() {
        assert_eq!(head_from_file("ref: refs/heads/.invalid\n"), None);
        assert_eq!(head_from_file("ref: refs/remotes/origin/main\n"), None);
        assert_eq!(head_from_file("ref: refs/heads/\n"), None);
        assert_eq!(head_from_file("garbage"), None);
    }
}
