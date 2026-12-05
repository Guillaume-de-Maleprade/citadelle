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
    /// The page skipped a whole-history walk and may differ from the exact
    /// one ([`Repo::quick_page_differs`]): a collapsed page from provisional
    /// start tips, or a topological page without a commit-graph, read from
    /// the recent tips and stopped 90 days back.
    pub provisional: bool,
}

/// How a page is read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Read {
    /// With file counts, exact.
    Full,
    /// Without file counts, exact.
    Exact,
    /// Without file counts, skipping any whole-history walk.
    Quick,
}

impl Repo {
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
        self.read_history_page(scope, order, skip, limit, Read::Full)
            .map(|(commits, _)| commits)
    }

    /// [`Repo::history_page`] without the file counts (each `files` is 0),
    /// most of a page's cost, and without a whole-history walk where it can
    /// (see [`QuickPage::provisional`]). A repo opening shows this first,
    /// then [`Repo::file_counts`] fills the counts in.
    pub fn history_page_without_files(
        &self,
        scope: &HistoryScope,
        order: HistoryOrder,
        skip: usize,
        limit: usize,
    ) -> Result<QuickPage, GitError> {
        let (commits, provisional) =
            self.read_history_page(scope, order, skip, limit, Read::Quick)?;
        Ok(QuickPage {
            commits,
            provisional,
        })
    }

    /// After a provisional [`QuickPage`] showing `shown` (its SHAs): reads
    /// the exact page (keeping a collapsed scope's start tips for the next
    /// pages) and tells whether its rows differ, so the history must be read
    /// again.
    pub fn quick_page_differs(
        &self,
        scope: &HistoryScope,
        order: HistoryOrder,
        limit: usize,
        shown: &[String],
    ) -> Result<bool, GitError> {
        let (exact, _) = self.read_history_page(scope, order, 0, limit, Read::Exact)?;
        Ok(exact.len() != shown.len() || exact.iter().zip(shown).any(|(c, sha)| c.sha != *sha))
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

    /// A page and whether it is provisional (only ever with [`Read::Quick`]).
    fn read_history_page(
        &self,
        scope: &HistoryScope,
        order: HistoryOrder,
        skip: usize,
        limit: usize,
        read: Read,
    ) -> Result<(Vec<Commit>, bool), GitError> {
        let mut log = git(self.root.as_ref());
        let args: &[&str] = if read == Read::Full {
            &log::ARGS
        } else {
            &log::ARGS_WITHOUT_FILES
        };
        log.arg("log").args(args).args(order.args()).args([
            log::FORMAT,
            &format!("--skip={skip}"),
            &format!("--max-count={limit}"),
        ]);
        let quick = read == Read::Quick && skip == 0;
        let mut provisional = false;
        let from = |tips: &[String]| -> Vec<u8> {
            tips.iter()
                .map(|tip| format!("{tip}\n"))
                .collect::<String>()
                .into_bytes()
        };
        let output = if order == HistoryOrder::FirstParent {
            let starts = if quick {
                self.provisional_starts(scope).map(|(starts, exact)| {
                    provisional = !exact;
                    starts
                })
            } else {
                self.collapsed_starts(scope)
            };
            starts.and_then(|starts| run_with_input(log.args(["--stdin", "--"]), from(&starts)))
        } else if quick && order == HistoryOrder::Topo && !self.has_commit_graph() {
            // Without a commit-graph, --topo-order walks the whole history
            // first; from the recent tips, stopped 90 days back, it doesn't.
            provisional = true;
            self.recent_tips(scope).and_then(|tips| {
                log.arg(format!("--since={}", tips.since));
                run_with_input(log.args(["--stdin", "--"]), from(&tips.recent))
            })
        } else {
            run(log.args(scope.revisions()).arg("--"))
        };
        match output {
            Ok(output) => Ok((log::parse_log(&output), provisional)),
            // An unborn HEAD (no commit yet) has an empty history, not an error.
            Err(_) if !self.has_commits()? => Ok((Vec::new(), false)),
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
