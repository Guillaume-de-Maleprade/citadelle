//! Merge collapse (spec §14): what a collapsed merge hides, read from git
//! when it expands or when a hidden commit is jumped to.
//!
//! A collapsed page is the scope's history along first parents only
//! ([`HistoryOrder::FirstParent`](crate::HistoryOrder::FirstParent)); a
//! commit off every first-parent chain is hidden by the merge that brought
//! it in.

use std::collections::HashMap;

use serde::Serialize;

use crate::log::{self, Commit};
use crate::process::{git, run};
use crate::{GitError, HistoryScope, Repo};

/// One side of a merge, as expanding it shows: the first-parent chain of the
/// merge's second (or later) parent, down to where it meets the merge's
/// first-parent chain.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SideChain {
    /// Newest first, with the same badge and refs as a history page.
    pub commits: Vec<Commit>,
    /// The first commit on the merge's first-parent chain that the side
    /// descends from, where the graph draws the side joining back; `None`
    /// when the side shares no history with it.
    pub meets: Option<String>,
}

impl Repo {
    /// The side chains of a merge with these `parents`, first parent first:
    /// one per later parent. Each chain is `git log --first-parent
    /// <parent> ^<first parent>`; it and its meeting point are read at once.
    pub fn merge_sides(&self, parents: &[String]) -> Result<Vec<SideChain>, GitError> {
        for parent in parents {
            log::commit_id(parent)?;
        }
        let Some((first, sides)) = parents.split_first() else {
            return Ok(Vec::new());
        };
        std::thread::scope(|scope| {
            let reads: Vec<_> = sides
                .iter()
                .map(|side| {
                    let commits = scope.spawn(move || self.side_commits(first, side));
                    let meets = scope.spawn(move || self.meets(first, side));
                    (commits, meets)
                })
                .collect();
            reads
                .into_iter()
                .map(|(commits, meets)| {
                    Ok(SideChain {
                        commits: commits.join().expect("git read thread panicked")?,
                        meets: meets.join().expect("git read thread panicked")?,
                    })
                })
                .collect()
        })
    }

    fn side_commits(&self, first: &str, side: &str) -> Result<Vec<Commit>, GitError> {
        let output = run(git(self.root.as_ref())
            .arg("log")
            .args(log::ARGS)
            .args(["--topo-order", "--first-parent", log::FORMAT])
            .args(["--end-of-options", side, &format!("^{first}"), "--"]))?;
        Ok(log::parse_log(&output))
    }

    /// The first commit along `first`'s first parents that `side` descends
    /// from: the parent of the last one it does not.
    fn meets(&self, first: &str, side: &str) -> Result<Option<String>, GitError> {
        let output = run(git(self.root.as_ref()).args([
            "rev-list",
            "--first-parent",
            "--parents",
            "--end-of-options",
            first,
            &format!("^{side}"),
        ]))?;
        let text = String::from_utf8_lossy(&output);
        Ok(match text.lines().last() {
            None => Some(first.to_owned()),
            Some(line) => line.split_whitespace().nth(1).map(str::to_owned),
        })
    }

    /// The merges to expand, outermost first, so the history list in `scope`
    /// shows commit `sha`: empty when it already shows, `None` when the
    /// scope's history lacks it. Two git calls at once: the scope's tips, and
    /// every commit of the scope that descends from `sha` with its parents.
    /// Then, from the tips, along first parents through those descendants: a
    /// chain that ends without reaching `sha` ends at the merge hiding it,
    /// and the search goes on from that merge's later parents.
    pub fn hiding_merges(
        &self,
        scope: &HistoryScope,
        sha: &str,
    ) -> Result<Option<Vec<String>>, GitError> {
        log::commit_id(sha)?;
        let (tips, descendants) = std::thread::scope(|threads| {
            let tips = threads.spawn(|| {
                run(git(self.root.as_ref())
                    .args(["rev-list", "--no-walk"])
                    .args(scope.revisions()))
            });
            let descendants = threads.spawn(|| {
                run(git(self.root.as_ref())
                    .args(["rev-list", "--parents"])
                    .arg(format!("--ancestry-path={sha}"))
                    .args(scope.revisions())
                    .arg(format!("^{sha}^@")))
            });
            let join = |handle: std::thread::ScopedJoinHandle<'_, _>| {
                handle.join().expect("git read thread panicked")
            };
            Ok::<_, GitError>((join(tips)?, join(descendants)?))
        })?;
        let descendants = String::from_utf8_lossy(&descendants);
        let parents: HashMap<&str, Vec<&str>> = descendants
            .lines()
            .filter_map(|line| {
                let mut ids = line.split_whitespace();
                Some((ids.next()?, ids.collect()))
            })
            .collect();
        let tips = String::from_utf8_lossy(&tips);
        Ok(hiding_path(
            &parents,
            tips.lines().map(str::trim).collect(),
            sha,
        ))
    }
}

/// The merges hiding `sha`, given the scope's `tips` and the parents of every
/// commit that descends from `sha` (itself included). A chain from any start
/// that reaches `sha` shows it; otherwise the first chain's last commit is
/// the merge to expand.
fn hiding_path<'a>(
    descendants: &HashMap<&'a str, Vec<&'a str>>,
    mut starts: Vec<&'a str>,
    sha: &str,
) -> Option<Vec<String>> {
    // The last commit along first parents that still descends from `sha`.
    let chain_end = |mut commit: &'a str| loop {
        match descendants[commit].first() {
            Some(first) if commit != sha && descendants.contains_key(first) => commit = first,
            _ => return commit,
        }
    };
    let mut merges = Vec::new();
    loop {
        let ends: Vec<&str> = starts
            .iter()
            .filter(|start| descendants.contains_key(*start))
            .map(|start| chain_end(start))
            .collect();
        if ends.contains(&sha) {
            return Some(merges);
        }
        let merge = *ends.first()?;
        merges.push(merge.to_owned());
        starts = descendants[merge][1..].to_vec();
    }
}
