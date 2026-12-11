//! A fixed three-process snapshot for the branch tree (spec §19).
use serde::{Deserialize, Serialize};

use crate::process::{git, run};
use crate::{GitError, Repo, Worktree};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TreeRefKind {
    Local,
    Remote,
    Tag,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeRef {
    pub kind: TreeRefKind,
    pub name: String,
    pub full_name: String,
    pub sha: String,
    pub current: bool,
    pub ahead: usize,
    pub behind: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stash {
    pub name: String,
    pub sha: String,
    pub subject: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchTree {
    pub refs: Vec<TreeRef>,
    pub stashes: Vec<Stash>,
    /// The Worktrees section, the main one first (#173).
    pub worktrees: Vec<Worktree>,
    /// The main branch, as a full ref name (spec §14): the branch
    /// `origin/HEAD` points to, as its local twin when one exists, else
    /// local `main`, else local `master`; `None` when none exists.
    pub main: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TreeWrite {
    CheckoutRemote,
    CheckoutTag,
    DeleteTag,
    ApplyStash,
    PopStash,
    DropStash,
}

impl Repo {
    pub fn tree_write(&self, action: TreeWrite, name: &str) -> Result<(), GitError> {
        let mut command = git(self.root.as_ref());
        match action {
            TreeWrite::CheckoutRemote | TreeWrite::CheckoutTag => {
                if self.markers.kind().is_some() {
                    return Err(GitError::Failed(
                        "Finish the operation in progress before switching branches".into(),
                    ));
                }
                match action {
                    TreeWrite::CheckoutRemote => {
                        let full = format!("refs/remotes/{name}");
                        run(git(self.root.as_ref()).args(["show-ref", "--verify", "--", &full]))?;
                        let (_, local) = name
                            .split_once('/')
                            .ok_or_else(|| GitError::Failed("Invalid remote branch".into()))?;
                        let exists = crate::process::output(git(self.root.as_ref()).args([
                            "show-ref",
                            "--verify",
                            "--quiet",
                            &format!("refs/heads/{local}"),
                        ]))?
                        .status
                        .success();
                        if exists {
                            return self.switch_branch(local);
                        }
                        command.args(["switch", "-c", local, "--track", "--end-of-options", &full]);
                    }
                    _ => {
                        command.args([
                            "switch",
                            "--detach",
                            "--end-of-options",
                            &format!("refs/tags/{name}"),
                        ]);
                    }
                }
            }
            TreeWrite::DeleteTag => {
                command.args(["tag", "-d", "--", name]);
            }
            TreeWrite::ApplyStash | TreeWrite::PopStash | TreeWrite::DropStash => {
                if !name
                    .strip_prefix("stash@{")
                    .and_then(|s| s.strip_suffix('}'))
                    .is_some_and(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit()))
                {
                    return Err(GitError::Failed("Invalid stash ref".into()));
                }
                let verb = match action {
                    TreeWrite::ApplyStash => "apply",
                    TreeWrite::PopStash => "pop",
                    _ => "drop",
                };
                command.args(["stash", verb, "--", name]);
            }
        }
        run(&mut command).map(drop)
    }

    pub fn branch_tree(&self) -> Result<BranchTree, GitError> {
        // upstream:track is supported by Git 2.40, unlike ahead-behind.
        let refs = run(git(self.root.as_ref()).args([
            "for-each-ref", "--sort=refname",
            "--format=%(refname)%00%(objectname)%00%(*objectname)%00%(HEAD)%00%(upstream:track)%00%(symref)%00%(objecttype)%00%(*objecttype)",
            "refs/heads/", "refs/remotes/", "refs/tags/",
        ]))?;
        let refs = String::from_utf8_lossy(&refs);
        let origin_head = refs.lines().find_map(|line| {
            let fields: Vec<_> = line.split('\0').collect();
            (fields.len() == 8 && fields[0] == "refs/remotes/origin/HEAD" && !fields[5].is_empty())
                .then(|| fields[5].to_owned())
        });
        let refs: Vec<TreeRef> = refs
            .lines()
            .filter_map(|line| {
                let fields: Vec<_> = line.split('\0').collect();
                if fields.len() != 8 || !fields[5].is_empty() {
                    return None;
                }
                let (kind, name) = if let Some(name) = fields[0].strip_prefix("refs/heads/") {
                    (TreeRefKind::Local, name)
                } else if let Some(name) = fields[0].strip_prefix("refs/remotes/") {
                    (TreeRefKind::Remote, name)
                } else {
                    (TreeRefKind::Tag, fields[0].strip_prefix("refs/tags/")?)
                };
                let sha = if fields[6] == "commit" {
                    fields[1]
                } else if fields[7] == "commit" {
                    fields[2]
                } else {
                    return None;
                };
                let count = |label: &str| {
                    fields[4]
                        .split(label)
                        .nth(1)
                        .and_then(|s| s.split(|c: char| !c.is_ascii_digit()).next())
                        .and_then(|s| s.parse().ok())
                        .unwrap_or(0)
                };
                Some(TreeRef {
                    kind,
                    name: name.into(),
                    full_name: fields[0].into(),
                    sha: sha.into(),
                    current: fields[3] == "*",
                    ahead: count("ahead "),
                    behind: count("behind "),
                })
            })
            .collect();
        let stashes = run(git(self.root.as_ref()).args([
            "stash",
            "list",
            "-z",
            "--format=%gd%x00%H%x00%gs",
        ]))?;
        let text = String::from_utf8_lossy(&stashes);
        let fields: Vec<_> = text.split('\0').collect();
        let stashes = fields
            .as_chunks::<3>()
            .0
            .iter()
            .filter(|f| !f[0].is_empty())
            .map(|f| Stash {
                name: f[0].into(),
                sha: f[1].into(),
                subject: f[2].into(),
            })
            .collect();
        let main = main_branch(&refs, origin_head.as_deref());
        Ok(BranchTree {
            main,
            refs,
            stashes,
            worktrees: self.worktrees()?,
        })
    }
}

/// The main branch among `refs` (spec §14), from the target of
/// `origin/HEAD` when it is set.
fn main_branch(refs: &[TreeRef], origin_head: Option<&str>) -> Option<String> {
    let exists = |name: &str| refs.iter().any(|r| r.full_name == name);
    let from_origin = origin_head.and_then(|target| {
        let local = format!(
            "refs/heads/{}",
            target.strip_prefix("refs/remotes/origin/")?
        );
        if exists(&local) {
            Some(local)
        } else {
            exists(target).then(|| target.to_owned())
        }
    });
    from_origin.or_else(|| {
        ["refs/heads/main", "refs/heads/master"]
            .into_iter()
            .find(|name| exists(name))
            .map(str::to_owned)
    })
}
