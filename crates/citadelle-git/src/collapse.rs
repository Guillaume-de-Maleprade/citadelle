//! Merge collapse (spec §14): what a collapsed merge hides, read from git
//! when it expands or when a hidden commit is jumped to.
//!
//! A collapsed page is the scope's history along first parents only
//! ([`HistoryOrder::FirstParent`](crate::HistoryOrder::FirstParent)), from
//! the scope's [start tips](Repo::collapsed_starts); a commit off every
//! first-parent chain is hidden by the merge that brought it in.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use serde::Serialize;

use crate::log::{self, Commit};
use crate::process::{git, run, run_with_input};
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

/// The start tips last worked out, keyed by the scope's tips they came from,
/// so the later pages of a collapsed list skip the walk (about 0.5 s on
/// git.git without a commit-graph file). Shared by every clone of a [`Repo`].
#[derive(Debug, Clone, Default)]
pub struct StartsCache(Arc<Mutex<Option<KeptStarts>>>);

/// The scope's tips as `git rev-list --no-walk` printed them, and the start
/// tips worked out from them.
type KeptStarts = (String, Vec<String>);

/// A cache never makes two repos different.
impl PartialEq for StartsCache {
    fn eq(&self, _: &StartsCache) -> bool {
        true
    }
}

impl Eq for StartsCache {}

/// A scope's tips, as [`Repo::recent_tips`] reads them.
pub(crate) struct RecentTips {
    /// Every tip, one per line, as `git rev-list --no-walk` prints them.
    pub all: String,
    pub count: usize,
    /// The tips committed since `since`, HEAD's first.
    pub recent: Vec<String>,
    /// 90 days before the newest tip, in seconds since the Unix epoch.
    pub since: i64,
}

impl StartsCache {
    /// The starts kept for exactly these tips.
    fn kept(&self, tips: &str) -> Option<Vec<String>> {
        let cache = self.0.lock().unwrap_or_else(|poison| poison.into_inner());
        cache
            .as_ref()
            .filter(|(key, _)| key == tips)
            .map(|(_, starts)| starts.clone())
    }

    fn keep(&self, tips: String, starts: Vec<String>) {
        *self.0.lock().unwrap_or_else(|poison| poison.into_inner()) = Some((tips, starts));
    }
}

impl Repo {
    /// Where the first-parent chains of a collapsed list in `scope` start:
    /// HEAD first, then every other tip of the scope
    /// that is no ancestor of another. A tip that is an ancestor of another
    /// is either on that tip's first-parent chain, and shows anyway, or only
    /// reachable through a merge's later parent, and is hidden: a merged
    /// branch never deleted, a tag on a side commit. HEAD always starts, so
    /// the current branch shows even once merged elsewhere, and lane 0 is
    /// always HEAD's first-parent chain.
    ///
    /// One call for the scope's tips, HEAD's first, then, when there are
    /// several, `git rev-list --stdin` over `<tip>` and `^<tip>^@` for each:
    /// what the tips reach that no tip's parent does is exactly the tips no
    /// other tip reaches. Fed on stdin, since git.git has about 1,000 tips.
    pub(crate) fn collapsed_starts(&self, scope: &HistoryScope) -> Result<Vec<String>, GitError> {
        let output = run(git(self.root.as_ref())
            .args(["rev-list", "--no-walk=unsorted"])
            .args(scope.revisions()))?;
        let tips = String::from_utf8_lossy(&output).into_owned();
        self.starts_of(tips, None)
    }

    /// The start tips worked out from `tips` (`git rev-list --no-walk`
    /// output, HEAD's first), kept for the next call with the same tips.
    /// `since`: only tips committed since then count, and the walk stops
    /// there, so it skips the full walk ([`Repo::provisional_starts`]); the
    /// result is not kept.
    fn starts_of(&self, tips: String, since: Option<i64>) -> Result<Vec<String>, GitError> {
        let mut lines = tips.lines().map(str::trim);
        let Some(head) = lines.next() else {
            return Ok(Vec::new());
        };
        if lines.next().is_none() {
            return Ok(vec![head.to_owned()]);
        }
        if let Some(starts) = self.starts.kept(&tips) {
            return Ok(starts);
        }
        let input: String = tips
            .lines()
            .map(str::trim)
            .map(|tip| format!("{tip}\n^{tip}^@\n"))
            .collect();
        let mut rev_list = git(self.root.as_ref());
        rev_list.args(["rev-list", "--stdin"]);
        if let Some(since) = since {
            rev_list.arg(format!("--since={since}"));
        }
        let output = run_with_input(&mut rev_list, input.into_bytes())?;
        let independent = String::from_utf8_lossy(&output);
        let starts: Vec<String> = std::iter::once(head)
            .chain(
                independent
                    .lines()
                    .map(str::trim)
                    .filter(|tip| *tip != head),
            )
            .map(str::to_owned)
            .collect();
        if since.is_none() {
            self.starts.keep(tips, starts.clone());
        }
        Ok(starts)
    }

    /// Start tips for a repo opening's first collapsed page, without the
    /// full walk [`Repo::collapsed_starts`] makes (0.6 s on git.git without
    /// a commit-graph): the kept starts when the tips are unchanged (`true`:
    /// exact), else those among the [recent tips](Repo::recent_tips)
    /// (`false`: provisional). Provisional starts can miss an old
    /// independent tip; [`Repo::collapsed_starts`] gives the exact ones.
    pub(crate) fn provisional_starts(
        &self,
        scope: &HistoryScope,
    ) -> Result<(Vec<String>, bool), GitError> {
        let tips = self.recent_tips(scope)?;
        if tips.count < 2 || self.starts.kept(&tips.all).is_some() {
            return Ok((self.starts_of(tips.all, None)?, true));
        }
        let recent: String = tips.recent.iter().map(|sha| format!("{sha}\n")).collect();
        Ok((self.starts_of(recent, Some(tips.since))?, false))
    }

    /// The scope's tips, and those committed in the 90 days before the
    /// newest (HEAD's always first): one git call. A walk from the recent
    /// tips that stops at `since` skips the old history a full walk reads.
    pub(crate) fn recent_tips(&self, scope: &HistoryScope) -> Result<RecentTips, GitError> {
        const WINDOW: i64 = 90 * 24 * 60 * 60;
        let output = run(git(self.root.as_ref())
            .args([
                "log",
                "--no-walk=unsorted",
                "--no-show-signature",
                "--format=%H %ct",
            ])
            .args(scope.revisions())
            .arg("--"))?;
        let text = String::from_utf8_lossy(&output);
        let dated: Vec<(&str, i64)> = text
            .lines()
            .filter_map(|line| {
                let (sha, time) = line.trim().split_once(' ')?;
                log::commit_id(sha).ok()?;
                Some((sha, time.parse().unwrap_or(0)))
            })
            .collect();
        let newest = dated.iter().map(|(_, time)| *time).max().unwrap_or(0);
        let since = newest - WINDOW;
        Ok(RecentTips {
            all: dated.iter().map(|(sha, _)| format!("{sha}\n")).collect(),
            count: dated.len(),
            recent: dated
                .iter()
                .enumerate()
                .filter(|(at, (_, time))| *at == 0 || *time >= since)
                .map(|(_, (sha, _))| (*sha).to_owned())
                .collect(),
            since,
        })
    }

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
        let (starts, descendants) = std::thread::scope(|threads| {
            let starts = threads.spawn(|| self.collapsed_starts(scope));
            let descendants = threads.spawn(|| {
                run(git(self.root.as_ref())
                    .args(["rev-list", "--parents"])
                    .arg(format!("--ancestry-path={sha}"))
                    .args(scope.revisions())
                    .arg(format!("^{sha}^@")))
            });
            let panicked = "git read thread panicked";
            Ok::<_, GitError>((
                starts.join().expect(panicked)?,
                descendants.join().expect(panicked)?,
            ))
        })?;
        let descendants = String::from_utf8_lossy(&descendants);
        let parents: HashMap<&str, Vec<&str>> = descendants
            .lines()
            .filter_map(|line| {
                let mut ids = line.split_whitespace();
                Some((ids.next()?, ids.collect()))
            })
            .collect();
        Ok(hiding_path(
            &parents,
            starts.iter().map(String::as_str).collect(),
            sha,
        ))
    }
}

/// The merges hiding `sha`, given the scope's start tips and the parents of every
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
