use std::path::Path;

use serde::Serialize;

use crate::log::{self, Commit};
use crate::process::{git, run};
use crate::status::{self, WorkingDirCounts};
use crate::{GitError, HistoryScope};

/// An open repo, as `git rev-parse` locates it (spec §11).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Repo {
    /// The working tree root, as `git rev-parse --show-toplevel` prints it
    /// (a Windows path with forward slashes).
    pub root: String,
    pub git_dir: String,
    pub common_dir: String,
}

impl Repo {
    /// Opens the repo holding `path`; a subfolder opens its working tree root.
    pub fn open(path: &Path) -> Result<Repo, GitError> {
        let not_a_repo = || GitError::NotARepo(path.display().to_string());
        if !path.is_dir() {
            return Err(not_a_repo());
        }
        let output = run(git(path).args([
            "rev-parse",
            "--path-format=absolute",
            "--show-toplevel",
            "--git-dir",
            "--git-common-dir",
        ]))
        .map_err(|error| match error {
            GitError::Failed(message) if message.contains("not a git repository") => not_a_repo(),
            other => other,
        })?;
        let text = String::from_utf8_lossy(&output);
        let mut lines = text.lines();
        let mut next = || lines.next().map(str::to_owned).ok_or_else(not_a_repo);
        Ok(Repo {
            root: next()?,
            git_dir: next()?,
            common_dir: next()?,
        })
    }

    /// One page of the scope's history, in git's default order (spec §14).
    pub fn history_page(
        &self,
        scope: &HistoryScope,
        skip: usize,
        limit: usize,
    ) -> Result<Vec<Commit>, GitError> {
        let output = run(git(self.root.as_ref())
            .args([
                "log",
                "-z",
                "--decorate=full",
                "--no-show-signature",
                log::FORMAT,
                &format!("--skip={skip}"),
                &format!("--max-count={limit}"),
            ])
            .args(scope.revisions())
            .arg("--"));
        match output {
            Ok(output) => Ok(log::parse_log(&output)),
            // An unborn HEAD (no commit yet) has an empty history, not an error.
            Err(_) if !self.has_commits()? => Ok(Vec::new()),
            Err(error) => Err(error),
        }
    }

    /// How many files sit in each zone, for the working-directory row (spec §14).
    pub fn working_dir_counts(&self) -> Result<WorkingDirCounts, GitError> {
        let output = run(git(self.root.as_ref()).args(status::ARGS))?;
        Ok(status::parse_status(&output))
    }

    fn has_commits(&self) -> Result<bool, GitError> {
        let status = git(self.root.as_ref())
            .args(["rev-parse", "--verify", "--quiet", "HEAD"])
            .stdout(std::process::Stdio::null())
            .status()?;
        Ok(status.success())
    }
}
