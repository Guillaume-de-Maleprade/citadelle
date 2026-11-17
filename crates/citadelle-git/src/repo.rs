use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::details::{self, CommitDetails};
use crate::diff;
use crate::log::{self, Commit};
use crate::process::{git, output, run, run_with_input};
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

    /// The current branch (`${head}`), `None` when HEAD is detached. An unborn
    /// branch (no commit yet) still has its name.
    pub fn head(&self) -> Result<Option<String>, GitError> {
        let output =
            output(git(self.root.as_ref()).args(["symbolic-ref", "--quiet", "--short", "HEAD"]))?;
        let name = String::from_utf8_lossy(&output.stdout).trim().to_owned();
        Ok((output.status.success() && !name.is_empty()).then_some(name))
    }

    /// The URL sign-in hints read the scheme and host from (spec §9.5): the
    /// current branch's upstream remote, else `origin`.
    pub fn remote_url(&self) -> Option<String> {
        let upstream = self
            .head()
            .ok()
            .flatten()
            .and_then(|branch| self.config(&format!("branch.{branch}.remote")));
        let remote = upstream.unwrap_or_else(|| "origin".to_owned());
        self.config(&format!("remote.{remote}.url"))
    }

    /// Whether `index.lock` is still there (spec §9.2, after a cancel).
    pub fn index_lock_left(&self) -> Result<bool, GitError> {
        Ok(self.index_lock().try_exists()?)
    }

    /// Removes a leftover `index.lock` (spec §9.2, Remove lock).
    pub fn remove_index_lock(&self) -> Result<(), GitError> {
        match std::fs::remove_file(self.index_lock()) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.into()),
            _ => Ok(()),
        }
    }

    fn index_lock(&self) -> PathBuf {
        Path::new(&self.git_dir).join("index.lock")
    }

    fn config(&self, key: &str) -> Option<String> {
        let output = output(git(self.root.as_ref()).args(["config", "--get", key])).ok()?;
        let value = String::from_utf8_lossy(&output.stdout).trim().to_owned();
        (output.status.success() && !value.is_empty()).then_some(value)
    }

    /// One commit's header and its changed files against the first parent (spec §15).
    /// Three git calls (header, raw entries, patch), plus one for binary sizes
    /// when the commit has binary files.
    pub fn commit_details(&self, sha: &str) -> Result<CommitDetails, GitError> {
        let is_sha = (4..=64).contains(&sha.len()) && sha.bytes().all(|b| b.is_ascii_hexdigit());
        if !is_sha {
            return Err(GitError::Failed(format!("Not a commit: {sha}")));
        }
        let commit = format!("{sha}^{{commit}}");
        let header = run(git(self.root.as_ref()).args([
            "show",
            "-s",
            "-z",
            "--decorate=full",
            "--no-show-signature",
            details::FORMAT,
            &commit,
        ]))?;
        let mut details = details::parse_header(&header)
            .ok_or_else(|| GitError::Failed(format!("Not a commit: {sha}")))?;
        let raw = run(self.show_diff(&commit).args(["--raw", "-z", "--no-abbrev"]))?;
        let patch = run(self
            .show_diff(&commit)
            .args(["-p", "--unified=3", "--submodule=short"]))?;
        let entries = diff::parse_raw(&raw);
        details.files = diff::pair(entries.clone(), diff::parse_patch(&patch));
        let blobs = diff::binary_blobs(&details.files, &entries);
        if !blobs.is_empty() {
            let input: String = blobs.iter().map(|blob| format!("{blob}\n")).collect();
            let sizes = diff::parse_sizes(&run_with_input(
                git(self.root.as_ref()).args(["cat-file", "--batch-check"]),
                input.into_bytes(),
            )?);
            diff::fill_sizes(&mut details.files, &entries, &sizes);
        }
        Ok(details)
    }

    /// `git show` of one commit's diff against its first parent, with every
    /// user setting that would change the output turned off.
    fn show_diff(&self, commit: &str) -> std::process::Command {
        let mut command = git(self.root.as_ref());
        command.args([
            "show",
            "--format=",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--no-relative",
            "--find-renames",
            "--root",
            "--diff-merges=first-parent",
            commit,
        ]);
        command
    }

    fn has_commits(&self) -> Result<bool, GitError> {
        let output =
            output(git(self.root.as_ref()).args(["rev-parse", "--verify", "--quiet", "HEAD"]))?;
        Ok(output.status.success())
    }
}
