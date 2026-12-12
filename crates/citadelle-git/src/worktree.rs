//! The repo's working trees (`git worktree`), as the branch tree's
//! Worktrees section lists and edits them (#173).
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::process::{git, run};
use crate::{GitError, Repo};

/// One entry of `git worktree list`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Worktree {
    /// The working tree root, with forward slashes as git prints it.
    pub path: String,
    /// The local branch checked out there, `None` when detached or bare.
    pub branch: Option<String>,
    /// The commit its HEAD is at; empty for a bare or unborn one.
    pub sha: String,
    /// The main working tree, the one the repo was made in: listed first.
    pub main: bool,
    /// The working tree this repo is open in.
    pub current: bool,
    pub locked: bool,
    /// Its folder is gone: only prune can clear it.
    pub missing: bool,
}

/// What a new working tree checks out.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewWorktree {
    /// The folder to make it in; it must not exist or be empty.
    pub path: String,
    pub branch: String,
    /// Creates `branch` at the current commit instead of checking out an existing one.
    pub create: bool,
    /// With `create`: the remote-tracking branch (`origin/feat/x`) the new
    /// branch starts from and tracks, as Check out as… does, in place of HEAD.
    #[serde(default)]
    pub upstream: Option<String>,
}

/// How a remove went: a working tree with changes stays unless forced.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Removal {
    Removed,
    /// It has uncommitted changes or untracked files; nothing was removed.
    HasChanges,
}

impl Repo {
    /// Every working tree, the main one first (`git worktree list`).
    pub fn worktrees(&self) -> Result<Vec<Worktree>, GitError> {
        let output = run(git(self.root.as_ref()).args(["worktree", "list", "--porcelain", "-z"]))?;
        let text = String::from_utf8_lossy(&output);
        Ok(parse_worktrees(&text, &self.root))
    }

    /// `git worktree add`: checks out `branch`, or creates it at HEAD (or at
    /// `upstream`, tracking it), in a new folder.
    pub fn add_worktree(&self, new: &NewWorktree) -> Result<(), GitError> {
        if new.path.trim().is_empty() || new.branch.trim().is_empty() {
            return Err(GitError::Failed(
                "A worktree needs a folder and a branch".into(),
            ));
        }
        if new.upstream.is_some() && !new.create {
            return Err(GitError::Failed(
                "A remote branch needs a new local branch".into(),
            ));
        }
        let mut command = git(self.root.as_ref());
        command.args(["worktree", "add", "--quiet"]);
        if let (true, Some(upstream)) = (new.create, &new.upstream) {
            let full = format!("refs/remotes/{upstream}");
            run(git(self.root.as_ref()).args(["show-ref", "--verify", "--quiet", "--", &full]))?;
            command.args([
                "--track",
                "-b",
                &new.branch,
                "--end-of-options",
                &new.path,
                &full,
            ]);
        } else if new.create {
            command.args(["-b", &new.branch, "--end-of-options", &new.path]);
        } else {
            command.args(["--end-of-options", &new.path, &new.branch]);
        }
        run(&mut command).map(drop)
    }

    /// `git worktree remove`. Without `force`, a working tree with
    /// uncommitted changes or untracked files is left as it is.
    pub fn remove_worktree(&self, path: &str, force: bool) -> Result<Removal, GitError> {
        let worktree = self.linked_worktree(path)?;
        if worktree.locked {
            return Err(GitError::Failed(
                "Unlock this worktree before removing it".into(),
            ));
        }
        if !force && !worktree.missing && has_changes(&worktree.path)? {
            return Ok(Removal::HasChanges);
        }
        let mut command = git(self.root.as_ref());
        command.args(["worktree", "remove"]);
        if force {
            command.arg("--force");
        }
        command.args(["--end-of-options", &worktree.path]);
        run(&mut command).map(|_| Removal::Removed)
    }

    /// Whether the linked working tree at `path` has uncommitted changes or
    /// untracked files: Remove asks before forcing (a missing one has none).
    pub fn worktree_has_changes(&self, path: &str) -> Result<bool, GitError> {
        let worktree = self.linked_worktree(path)?;
        if worktree.missing {
            return Ok(false);
        }
        has_changes(&worktree.path)
    }

    /// `git worktree prune`: forgets the working trees whose folder is gone.
    pub fn prune_worktrees(&self) -> Result<(), GitError> {
        run(git(self.root.as_ref()).args(["worktree", "prune"])).map(drop)
    }

    /// `git worktree unlock`.
    pub fn unlock_worktree(&self, path: &str) -> Result<(), GitError> {
        let worktree = self.linked_worktree(path)?;
        run(git(self.root.as_ref()).args([
            "worktree",
            "unlock",
            "--end-of-options",
            &worktree.path,
        ]))
        .map(drop)
    }

    /// The linked working tree at `path`; the main one and unknown paths are refused.
    fn linked_worktree(&self, path: &str) -> Result<Worktree, GitError> {
        let worktree = self
            .worktrees()?
            .into_iter()
            .find(|worktree| same_path(&worktree.path, path))
            .ok_or_else(|| GitError::Failed(format!("{path} is not a worktree of this repo")))?;
        if worktree.main {
            return Err(GitError::Failed(
                "The main worktree can't be removed or unlocked".into(),
            ));
        }
        Ok(worktree)
    }
}

/// Whether the working tree at `path` has uncommitted changes or untracked files.
fn has_changes(path: &str) -> Result<bool, GitError> {
    let output =
        run(git(path.as_ref()).args(["status", "--porcelain", "--untracked-files=normal"]))?;
    Ok(!output.is_empty())
}

/// Paths as git and Windows write them: slashes either way, any case.
fn same_path(a: &str, b: &str) -> bool {
    let normal = |path: &str| path.replace('\\', "/").trim_end_matches('/').to_lowercase();
    normal(a) == normal(b)
}

/// Parses `git worktree list --porcelain -z`: one NUL-ended line per
/// attribute, an empty line after each entry.
fn parse_worktrees(text: &str, root: &str) -> Vec<Worktree> {
    let mut worktrees = Vec::new();
    let mut entry: Option<Worktree> = None;
    for line in text.split('\0') {
        if line.is_empty() {
            worktrees.extend(entry.take());
            continue;
        }
        let (key, value) = line.split_once(' ').unwrap_or((line, ""));
        if key == "worktree" {
            worktrees.extend(entry.take());
            entry = Some(Worktree {
                path: value.to_owned(),
                branch: None,
                sha: String::new(),
                main: worktrees.is_empty(),
                current: same_path(value, root),
                locked: false,
                missing: !Path::new(value).is_dir(),
            });
            continue;
        }
        let Some(worktree) = entry.as_mut() else {
            continue;
        };
        match key {
            "HEAD" => worktree.sha = value.to_owned(),
            "branch" => {
                worktree.branch = Some(value.strip_prefix("refs/heads/").unwrap_or(value).into());
            }
            "locked" => worktree.locked = true,
            "prunable" => worktree.missing = true,
            _ => {}
        }
    }
    worktrees.extend(entry);
    worktrees
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_main_a_locked_and_a_missing_worktree() {
        let here = std::env::current_dir().unwrap();
        let here = here.to_string_lossy().replace('\\', "/");
        let text = format!(
            "worktree {here}\0HEAD abc\0branch refs/heads/main\0\0\
             worktree {here}\0HEAD def\0detached\0locked because\0\0\
             worktree C:/gone/away\0HEAD 123\0branch refs/heads/feat/x\0prunable gitdir file points to non-existent location\0\0"
        );
        let list = parse_worktrees(&text, &here);
        assert_eq!(list.len(), 3);
        assert!(list[0].main && list[0].current && !list[0].missing);
        assert_eq!(list[0].branch.as_deref(), Some("main"));
        assert!(!list[1].main && list[1].locked && list[1].branch.is_none());
        assert_eq!(list[1].sha, "def");
        assert!(list[2].missing);
        assert_eq!(list[2].branch.as_deref(), Some("feat/x"));
    }

    #[test]
    fn same_path_ignores_slashes_and_case() {
        assert!(same_path("C:/Code/a", "c:\\code\\a\\"));
        assert!(!same_path("C:/code/a", "C:/code/ab"));
    }
}
