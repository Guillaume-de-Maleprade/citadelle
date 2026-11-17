use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::details::{self, CommitDetails};
use crate::diff;
use crate::log::{self, Commit};
use crate::patch::{self, Direction, Pick, RawFilePatch};
use crate::process::{git, output, run, run_with_input};
use crate::status::{self, WorkingDirCounts};
use crate::trash::Trash;
use crate::zones::{self, HunkPick, WorkingDirChanges, ZoneFile};
use crate::{GitError, HistoryScope};

/// Where HEAD points, as the branch switcher shows it (spec §18.1).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum HeadState {
    /// On a branch, born or not.
    Branch { name: String },
    /// "Detached at `a1b2c3d`".
    Detached { sha: String },
}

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

    /// Both zones of the changes pane (spec §16.1). Five git calls (raw
    /// entries and patch per zone, untracked paths), plus one for binary sizes.
    pub fn working_dir_changes(&self) -> Result<WorkingDirChanges, GitError> {
        let unstaged_raw = run(self.diff(false).args(["--raw", "-z", "--no-abbrev"]))?;
        let unstaged_patch = run(self.diff(false).arg("-p"))?;
        let staged_raw = run(self.diff(true).args(["--raw", "-z", "--no-abbrev"]))?;
        let staged_patch = run(self.diff(true).arg("-p"))?;
        let untracked = run(git(self.root.as_ref()).args([
            "--no-optional-locks",
            "ls-files",
            "--others",
            "--exclude-standard",
            "-z",
        ]))?;
        let mut unstaged = zones::zone_files(&unstaged_raw, &unstaged_patch);
        let mut staged = zones::zone_files(&staged_raw, &staged_patch);
        let blobs: Vec<&str> = zones::binary_blobs(&unstaged)
            .chain(zones::binary_blobs(&staged))
            .collect();
        if !blobs.is_empty() {
            let input: String = blobs.iter().map(|blob| format!("{blob}\n")).collect();
            let sizes = diff::parse_sizes(&run_with_input(
                git(self.root.as_ref()).args(["cat-file", "--batch-check"]),
                input.into_bytes(),
            )?);
            let root: &Path = self.root.as_ref();
            zones::fill_sizes(root, &mut unstaged, &sizes, true);
            zones::fill_sizes(root, &mut staged, &sizes, false);
        }
        let tracked = |files: Vec<(crate::FileDiff, diff::RawEntry)>| -> Vec<ZoneFile> {
            files
                .into_iter()
                .map(|(diff, _)| ZoneFile {
                    diff,
                    untracked: false,
                })
                .collect()
        };
        let mut changes = WorkingDirChanges {
            unstaged: tracked(unstaged),
            staged: tracked(staged),
        };
        changes.unstaged.extend(
            zones::parse_paths(&untracked)
                .iter()
                .filter(|path| !path.ends_with('/'))
                .map(|path| zones::untracked_file(self.root.as_ref(), path)),
        );
        zones::sort(&mut changes.unstaged);
        zones::sort(&mut changes.staged);
        Ok(changes)
    }

    /// `git diff` of one zone: working tree vs index, or (`cached`) index vs
    /// HEAD with renames found. A read: it takes no optional lock.
    fn diff(&self, cached: bool) -> std::process::Command {
        let mut command = git(self.root.as_ref());
        command
            .args(["--no-optional-locks", "--literal-pathspecs", "diff"])
            .args(zones::DIFF_FLAGS);
        if cached {
            command.args(["--cached", "--find-renames"]);
        } else {
            command.arg("--no-renames");
        }
        command
    }

    /// Stages whole files: `git add -- <paths>` (spec §16.2). Takes deletions
    /// and untracked files too.
    pub fn stage_files(&self, paths: &[String]) -> Result<(), GitError> {
        run(self.write().args(["add", "--"]).args(paths)).map(drop)
    }

    /// Unstages whole files: `git restore --staged -- <paths>`; before the
    /// first commit, which has no HEAD to restore from, `git rm --cached`.
    pub fn unstage_files(&self, paths: &[String]) -> Result<(), GitError> {
        let mut command = self.write();
        if self.has_commits()? {
            command.args(["restore", "--staged", "--"]);
        } else {
            command.args(["rm", "--cached", "-r", "-q", "--"]);
        }
        run(command.args(paths)).map(drop)
    }

    /// Discards whole Unstaged files (spec §16.4). Git, not the caller, says
    /// which are untracked: those go to `trash` (the Recycle Bin), never
    /// `git clean`; `git restore -- <paths>` puts the others back to their
    /// index copy.
    pub fn discard_files(&self, paths: &[String], trash: &Trash<'_>) -> Result<(), GitError> {
        if paths.is_empty() {
            return Ok(());
        }
        let listed = run(self
            .write()
            .args(["ls-files", "--others", "--exclude-standard", "-z", "--"])
            .args(paths))?;
        let untracked = zones::parse_paths(&listed);
        for path in &untracked {
            trash(&Path::new(&self.root).join(path)).map_err(trash_failed)?;
        }
        let tracked: Vec<&String> = paths
            .iter()
            .filter(|path| !untracked.contains(path))
            .collect();
        if tracked.is_empty() {
            return Ok(());
        }
        run(self.write().args(["restore", "--"]).args(tracked)).map(drop)
    }

    /// Stage all: every change in the working tree, untracked files included.
    pub fn stage_all(&self) -> Result<(), GitError> {
        run(self.write().args(["add", "--all"])).map(drop)
    }

    /// Unstage all: the index back to HEAD, or emptied before the first commit.
    pub fn unstage_all(&self) -> Result<(), GitError> {
        let mut command = self.write();
        if self.has_commits()? {
            command.args(["reset", "-q", "--"]);
        } else {
            command.args(["rm", "--cached", "-r", "-q", "--ignore-unmatch", "--", "."]);
        }
        run(&mut command).map(drop)
    }

    /// Stages hunks or lines of one Unstaged file (spec §16.2): a patch built
    /// from git's diff of that file, piped to `git apply --cached`. An
    /// untracked file's diff is read from disk, as the zone drew it.
    pub fn stage_hunks(
        &self,
        path: &str,
        untracked: bool,
        picks: &[HunkPick],
    ) -> Result<(), GitError> {
        let diff = self.unstaged_diff(path, untracked, Apply::Stage)?;
        let (file, picks) = checked_picks(path, &diff, picks, Apply::Stage)?;
        self.apply(path, &file, &picks, Apply::Stage)
    }

    /// Unstages hunks or lines of one Staged file: the same patch, applied
    /// with `--reverse`. A renamed file passes its old path too, so git
    /// still sees the rename.
    pub fn unstage_hunks(
        &self,
        path: &str,
        old_path: Option<&str>,
        picks: &[HunkPick],
    ) -> Result<(), GitError> {
        let mut command = self.diff(true);
        command.args(["-p", "--"]).args(old_path).arg(path);
        let diff = run(&mut command)?;
        let (file, picks) = checked_picks(path, &diff, picks, Apply::Unstage)?;
        self.apply(path, &file, &picks, Apply::Unstage)
    }

    /// Commits the Staged zone with `message` as written (spec §17.1): the
    /// text goes through a temp file to `git commit -F`, since stdin is
    /// always null (§4).
    pub fn commit(&self, message: &str) -> Result<(), GitError> {
        let mut file = tempfile::Builder::new()
            .prefix("citadelle-commit-")
            .suffix(".txt")
            .tempfile()?;
        std::io::Write::write_all(&mut file, message.as_bytes())?;
        // Closed before git reads it; deleted when `path` drops.
        let path = file.into_temp_path();
        let result = output(
            git(self.root.as_ref())
                .args(["commit", "--quiet", "-F"])
                .arg(&*path),
        )?;
        if result.status.success() {
            return Ok(());
        }
        // A refusal ("nothing added to commit") and hook output can come on
        // either stream; the failure toast shows both.
        let text = [&result.stderr, &result.stdout]
            .iter()
            .map(|bytes| String::from_utf8_lossy(bytes).trim().to_owned())
            .filter(|text| !text.is_empty())
            .collect::<Vec<_>>()
            .join("\n");
        Err(GitError::Failed(if text.is_empty() {
            "git commit failed".to_owned()
        } else {
            text
        }))
    }

    /// Discards hunks or lines of one Unstaged file (spec §16.4): the reverse
    /// patch, applied to the working tree. Picking all of an untracked file
    /// discards the whole file, so it goes to `trash`.
    pub fn discard_hunks(
        &self,
        path: &str,
        untracked: bool,
        picks: &[HunkPick],
        trash: &Trash<'_>,
    ) -> Result<(), GitError> {
        let diff = self.unstaged_diff(path, untracked, Apply::Discard)?;
        let (file, checked) = checked_picks(path, &diff, picks, Apply::Discard)?;
        let everything = file.hunks.iter().enumerate().all(|(index, hunk)| {
            checked.iter().any(|pick| {
                pick.hunk == index
                    && pick
                        .lines
                        .as_ref()
                        .is_none_or(|lines| (0..hunk.lines.len()).all(|line| lines.contains(&line)))
            })
        });
        if untracked && everything {
            return trash(&Path::new(&self.root).join(path)).map_err(trash_failed);
        }
        self.apply(path, &file, &checked, Apply::Discard)
    }

    /// One Unstaged file's diff: git's, or for an untracked file, read from
    /// disk as the zone drew it.
    fn unstaged_diff(&self, path: &str, untracked: bool, how: Apply) -> Result<Vec<u8>, GitError> {
        if !untracked {
            return run(self.diff(false).args(["-p", "--", path]));
        }
        let full = Path::new(&self.root).join(path);
        let content = std::fs::read(&full)?;
        zones::untracked_patch(path, zones::untracked_mode(&full), &content)
            .ok_or_else(|| changed_on_disk(path, how))
    }

    /// Pipes the patch for these picks to `git apply`: into the index to
    /// stage or unstage, reversed onto the working tree to discard.
    fn apply(
        &self,
        path: &str,
        file: &RawFilePatch,
        picks: &[Pick],
        how: Apply,
    ) -> Result<(), GitError> {
        // A discard reverses the Unstaged patch, as unstaging reverses the
        // Staged one: lines not picked are kept the same way.
        let direction = match how {
            Apply::Stage => Direction::Stage,
            Apply::Unstage | Apply::Discard => Direction::Unstage,
        };
        let patch = patch::build_patch(path, file, picks, direction);
        let mut command = self.write();
        command.args(["apply", "--whitespace=nowarn"]);
        if how != Apply::Discard {
            command.arg("--cached");
        }
        if direction == Direction::Unstage {
            command.arg("--reverse");
        }
        run_with_input(command.arg("-"), patch).map(drop)
    }

    /// A `git` command for the app's own writes: pathspecs taken literally, so
    /// a file named `:x` or `*` is that file.
    fn write(&self) -> std::process::Command {
        let mut command = git(self.root.as_ref());
        command.arg("--literal-pathspecs");
        command
    }

    /// The current branch (`${head}`), `None` when HEAD is detached. An unborn
    /// branch (no commit yet) still has its name.
    pub fn head(&self) -> Result<Option<String>, GitError> {
        let output = output(git(self.root.as_ref()).args(["symbolic-ref", "--quiet", "HEAD"]))?;
        let full_name = String::from_utf8_lossy(&output.stdout);
        let name = full_name
            .trim()
            .strip_prefix("refs/heads/")
            .unwrap_or("")
            .to_owned();
        Ok((output.status.success() && !name.is_empty()).then_some(name))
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

    /// Checks out a local branch: `git switch <branch>` (spec §18.1). A
    /// refusal (local changes would be overwritten) fails with git's message.
    pub fn switch_branch(&self, branch: &str) -> Result<(), GitError> {
        run(git(self.root.as_ref()).args([
            "switch",
            "--quiet",
            "--no-guess",
            "--end-of-options",
            branch,
        ]))
        .map(drop)
    }

    /// The local branch names, sorted A to Z: what a `branch` input picks
    /// from (spec §6.4).
    pub fn local_branches(&self) -> Result<Vec<String>, GitError> {
        let output = run(git(self.root.as_ref()).args([
            "for-each-ref",
            "--sort=refname",
            "--format=%(refname:lstrip=2)",
            "refs/heads",
        ]))?;
        Ok(String::from_utf8_lossy(&output)
            .lines()
            .filter(|line| !line.is_empty())
            .map(str::to_owned)
            .collect())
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

/// What a hunk or line write does with the picked changes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Apply {
    Stage,
    Unstage,
    Discard,
}

/// Checks each picked hunk still reads as the zone drew it, and turns the
/// picks into the patch builder's.
fn checked_picks(
    path: &str,
    diff: &[u8],
    picks: &[HunkPick],
    how: Apply,
) -> Result<(RawFilePatch, Vec<Pick>), GitError> {
    let drawn = diff::parse_patch(diff);
    let mut raw = patch::parse_raw_patch(diff);
    let (Some(section), false) = (drawn.first(), raw.is_empty()) else {
        return Err(changed_on_disk(path, how));
    };
    let file = raw.swap_remove(0);
    let unchanged = picks
        .iter()
        .all(|pick| section.hunks.get(pick.index) == Some(&pick.hunk));
    if !unchanged || section.hunks.len() != file.hunks.len() {
        return Err(changed_on_disk(path, how));
    }
    let picks = picks
        .iter()
        .map(|pick| Pick {
            hunk: pick.index,
            lines: pick.lines.clone(),
        })
        .collect();
    Ok((file, picks))
}

/// The error for a hunk that no longer reads as the zone drew it (spec §16.5).
fn changed_on_disk(path: &str, how: Apply) -> GitError {
    let done = match how {
        Apply::Stage => "staged",
        Apply::Unstage => "unstaged",
        Apply::Discard => "discarded",
    };
    GitError::Failed(format!(
        "{path} changed on disk since its diff was drawn; nothing was {done}"
    ))
}

/// A Recycle Bin refusal, in its own words rather than as a git spawn error.
fn trash_failed(error: std::io::Error) -> GitError {
    GitError::Failed(error.to_string())
}
