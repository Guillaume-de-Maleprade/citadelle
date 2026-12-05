//! History pages (spec §14): the rows of the history list, read a page at a
//! time, and what makes the first page of a repo opening quick.

use std::path::Path;

use serde::Serialize;

use crate::log::{self, Commit};
use crate::process::{git, run, run_with_input};
use crate::{GitError, HistoryOrder, HistoryScope, Repo};

/// How many files one commit changed, for a row of a history page read
/// without them ([`Repo::history_page_without_files`]).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileCount {
    pub sha: String,
    pub files: u32,
}

/// A repo opening's first history page, read without file counts
/// ([`Repo::history_page_without_files`]).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QuickPage {
    pub commits: Vec<Commit>,
    /// The start tips a collapsed page used when they were provisional:
    /// the exact ones ([`Repo::starts_differ`]) may give other rows.
    pub provisional_starts: Option<Vec<String>>,
}

impl Repo {
    /// After a [`QuickPage`] with provisional starts: works out the scope's
    /// exact start tips (the full walk, kept for the next pages) and tells
    /// whether they differ, so the page must be read again.
    pub fn starts_differ(
        &self,
        scope: &HistoryScope,
        provisional: &[String],
    ) -> Result<bool, GitError> {
        let mut exact = self.collapsed_starts(scope)?;
        let mut provisional = provisional.to_vec();
        exact.sort();
        provisional.sort();
        Ok(exact != provisional)
    }

    /// One page of the scope's history in `order` (spec §14). A collapsed
    /// page starts from the scope's [start tips](Repo::collapsed_starts),
    /// given on stdin, rather than from its revisions.
    pub fn history_page(
        &self,
        scope: &HistoryScope,
        order: HistoryOrder,
        skip: usize,
        limit: usize,
    ) -> Result<Vec<Commit>, GitError> {
        self.read_history_page(scope, order, skip, limit, true)
            .map(|(commits, _)| commits)
    }

    /// [`Repo::history_page`] without the file counts (each `files` is 0):
    /// counting files diffs every commit, most of a page's cost. A repo
    /// opening shows this first, then [`Repo::file_counts`] fills them in.
    pub fn history_page_without_files(
        &self,
        scope: &HistoryScope,
        order: HistoryOrder,
        skip: usize,
        limit: usize,
    ) -> Result<QuickPage, GitError> {
        let (commits, provisional_starts) =
            self.read_history_page(scope, order, skip, limit, false)?;
        Ok(QuickPage {
            commits,
            provisional_starts,
        })
    }

    /// The files each of these commits changed, as a history page counts
    /// them, in the order given; an unknown commit fails the read.
    pub fn file_counts(&self, shas: &[String]) -> Result<Vec<FileCount>, GitError> {
        if shas.is_empty() {
            return Ok(Vec::new());
        }
        let mut input = String::new();
        for sha in shas {
            input.push_str(log::commit_id(sha)?);
            input.push('\n');
        }
        let mut log = git(self.root.as_ref());
        log.args(["log", "--no-walk=unsorted"])
            .args(log::ARGS)
            .args([log::FORMAT, "--stdin", "--"]);
        let output = run_with_input(&mut log, input.into_bytes())?;
        Ok(log::parse_log(&output)
            .into_iter()
            .map(|commit| FileCount {
                sha: commit.sha,
                files: commit.files,
            })
            .collect())
    }

    fn read_history_page(
        &self,
        scope: &HistoryScope,
        order: HistoryOrder,
        skip: usize,
        limit: usize,
        files: bool,
    ) -> Result<(Vec<Commit>, Option<Vec<String>>), GitError> {
        let mut log = git(self.root.as_ref());
        let args: &[&str] = if files {
            &log::ARGS
        } else {
            &log::ARGS_WITHOUT_FILES
        };
        log.arg("log").args(args).args(order.args()).args([
            log::FORMAT,
            &format!("--skip={skip}"),
            &format!("--max-count={limit}"),
        ]);
        // A collapsed page without files is a repo opening's first: its
        // starts may be provisional, to skip the full walk.
        let mut provisional = None;
        let output = if order == HistoryOrder::FirstParent {
            let starts = if files {
                self.collapsed_starts(scope)
            } else {
                self.provisional_starts(scope).map(|(starts, known)| {
                    if !known {
                        provisional = Some(starts.clone());
                    }
                    starts
                })
            };
            starts.and_then(|starts| {
                let input: String = starts.iter().map(|tip| format!("{tip}\n")).collect();
                run_with_input(log.args(["--stdin", "--"]), input.into_bytes())
            })
        } else {
            run(log.args(scope.revisions()).arg("--"))
        };
        match output {
            Ok(output) => Ok((log::parse_log(&output), provisional)),
            // An unborn HEAD (no commit yet) has an empty history, not an error.
            Err(_) if !self.has_commits()? => Ok((Vec::new(), None)),
            Err(error) => Err(error),
        }
    }

    /// Whether git keeps a commit-graph file for this repo: with one, a
    /// topological history page reads only the commits it shows; without,
    /// it walks the whole history first (0.6 s on git.git).
    pub fn has_commit_graph(&self) -> bool {
        let info = Path::new(&self.common_dir).join("objects/info");
        info.join("commit-graph").is_file()
            || info.join("commit-graphs/commit-graph-chain").is_file()
    }

    /// Writes the commit-graph file of every reachable commit, as `git gc`
    /// and `git maintenance` do, unless the repo has one or turns them off
    /// (`core.commitGraph = false`). Seconds on a large repo: run it in the
    /// background. Git takes its own lock and swaps the file in at once.
    pub fn write_commit_graph(&self) -> Result<(), GitError> {
        let off = self.config("core.commitGraph").is_some_and(|value| {
            matches!(
                value.to_ascii_lowercase().as_str(),
                "false" | "no" | "off" | "0"
            )
        });
        if off || self.has_commit_graph() {
            return Ok(());
        }
        run(git(self.root.as_ref()).args([
            "--no-optional-locks",
            "commit-graph",
            "write",
            "--reachable",
            "--no-progress",
        ]))
        .map(drop)
    }
}
