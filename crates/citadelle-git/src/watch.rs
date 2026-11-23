//! What the window watches in an open repo, and what each changed path means
//! for the views (spec §23.1, §23.3). Pure path logic: the app owns the OS
//! watch and the debounce.

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::Repo;

/// The kind of change one watched path stands for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Change {
    /// `HEAD`, `refs/` or `packed-refs`: the history and both zones.
    Refs,
    /// The `index`: both zones.
    Index,
    /// A file of the working tree: both zones.
    WorkingTree,
    /// An operation marker (spec §24.1): banner, zones, commit-box pre-fill.
    Operation,
}

/// The changes of a burst, merged: what the frontend refreshes (spec §23.3).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoChanges {
    pub refs: bool,
    pub index: bool,
    pub working_tree: bool,
    pub operation: bool,
    /// The watcher overflowed or failed: refresh everything.
    pub overflow: bool,
}

impl RepoChanges {
    pub fn add(&mut self, change: Change) {
        match change {
            Change::Refs => self.refs = true,
            Change::Index => self.index = true,
            Change::WorkingTree => self.working_tree = true,
            Change::Operation => self.operation = true,
        }
    }

    pub fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

/// The folders watched for one open repo, and how their paths read.
#[derive(Debug, Clone)]
pub struct WatchSet {
    root: String,
    git_dir: String,
    common_dir: String,
}

impl WatchSet {
    pub fn new(repo: &Repo) -> Self {
        Self {
            root: normalize(&repo.root),
            git_dir: normalize(&repo.git_dir),
            common_dir: normalize(&repo.common_dir),
        }
    }

    /// The folders to watch recursively: the working tree, the git dir and
    /// the common dir, without one that sits inside another.
    pub fn folders(&self) -> Vec<PathBuf> {
        let all = [&self.root, &self.git_dir, &self.common_dir];
        let mut folders: Vec<&String> = Vec::new();
        for folder in all {
            let covered = all
                .iter()
                .any(|other| *other != folder && inside(folder, other).is_some());
            if !covered && !folders.iter().any(|seen| inside(folder, seen).is_some()) {
                folders.push(folder);
            }
        }
        folders.into_iter().map(PathBuf::from).collect()
    }

    /// What a changed path means, or `None` for a path the views ignore.
    pub fn classify(&self, path: &Path) -> Option<Change> {
        let path = normalize(&path.to_string_lossy());
        // The most specific folder first: a linked worktree's git dir sits
        // inside the common dir, and a plain git dir inside the working tree.
        if let Some(rel) = inside(&path, &self.git_dir) {
            return git_dir_change(rel, true);
        }
        if let Some(rel) = inside(&path, &self.common_dir) {
            // Other linked worktrees' own files are not ours.
            if rel == "worktrees" || rel.starts_with("worktrees/") {
                return None;
            }
            return git_dir_change(rel, self.common_dir == self.git_dir);
        }
        inside(&path, &self.root).map(|_| Change::WorkingTree)
    }
}

/// `path` relative to `folder` (empty for the folder itself), or `None` when
/// it lies outside.
fn inside<'a>(path: &'a str, folder: &str) -> Option<&'a str> {
    let head = path.get(..folder.len())?;
    let same = if cfg!(windows) {
        head.eq_ignore_ascii_case(folder)
    } else {
        head == folder
    };
    if !same {
        return None;
    }
    let rest = &path[folder.len()..];
    if rest.is_empty() {
        Some(rest)
    } else {
        rest.strip_prefix('/')
    }
}

/// What a path inside a git folder means. `own` is false for the common dir
/// of a linked worktree, whose index and markers belong to the main worktree.
fn git_dir_change(rel: &str, own: bool) -> Option<Change> {
    let first = rel.split('/').next().unwrap_or("");
    if rel.is_empty() || first == "objects" || first == "logs" || rel.ends_with(".lock") {
        return None;
    }
    match first {
        "HEAD" | "packed-refs" | "refs" => Some(Change::Refs),
        "index" if own && rel == "index" => Some(Change::Index),
        "MERGE_HEAD" | "CHERRY_PICK_HEAD" | "REVERT_HEAD" | "rebase-merge" | "rebase-apply"
        | "sequencer" | "MERGE_MSG"
            if own =>
        {
            Some(Change::Operation)
        }
        _ => None,
    }
}

/// Forward slashes, no trailing slash, no `\\?\` prefix. On Windows, paths
/// compare without case (see `inside`).
fn normalize(path: &str) -> String {
    let path = path.strip_prefix(r"\\?\").unwrap_or(path);
    path.replace('\\', "/").trim_end_matches('/').to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repo(root: &str, git_dir: &str, common_dir: &str) -> WatchSet {
        WatchSet::new(&Repo {
            root: root.to_owned(),
            git_dir: git_dir.to_owned(),
            common_dir: common_dir.to_owned(),
            markers: Default::default(),
            starts: Default::default(),
        })
    }

    fn plain() -> WatchSet {
        repo("/code/app", "/code/app/.git", "/code/app/.git")
    }

    fn classify(set: &WatchSet, path: &str) -> Option<Change> {
        set.classify(Path::new(path))
    }

    #[test]
    fn a_plain_repo_watches_only_its_working_tree() {
        assert_eq!(plain().folders(), vec![PathBuf::from("/code/app")]);
    }

    #[test]
    fn a_linked_worktree_also_watches_the_main_git_dir() {
        let set = repo(
            "/code/app-feature",
            "/code/app/.git/worktrees/app-feature",
            "/code/app/.git",
        );
        assert_eq!(
            set.folders(),
            vec![
                PathBuf::from("/code/app-feature"),
                PathBuf::from("/code/app/.git")
            ]
        );
    }

    #[test]
    fn a_separate_git_dir_is_watched_too() {
        let set = repo("/code/app", "/git/app.git", "/git/app.git");
        assert_eq!(
            set.folders(),
            vec![PathBuf::from("/code/app"), PathBuf::from("/git/app.git")]
        );
    }

    #[test]
    fn head_refs_and_packed_refs_are_ref_changes() {
        let set = plain();
        for path in [
            "/code/app/.git/HEAD",
            "/code/app/.git/packed-refs",
            "/code/app/.git/refs/heads/main",
            "/code/app/.git/refs/remotes/origin/main",
            "/code/app/.git/refs",
        ] {
            assert_eq!(classify(&set, path), Some(Change::Refs), "{path}");
        }
    }

    #[test]
    fn the_index_is_an_index_change() {
        assert_eq!(
            classify(&plain(), "/code/app/.git/index"),
            Some(Change::Index)
        );
    }

    #[test]
    fn a_working_tree_file_is_a_working_tree_change() {
        let set = plain();
        assert_eq!(
            classify(&set, "/code/app/src/main.rs"),
            Some(Change::WorkingTree)
        );
        // The repo file is a working-tree file too; its reload is the config's (§25).
        assert_eq!(
            classify(&set, "/code/app/.citadelle.toml"),
            Some(Change::WorkingTree)
        );
    }

    #[test]
    fn operation_markers_are_operation_changes() {
        let set = plain();
        for path in [
            "/code/app/.git/MERGE_HEAD",
            "/code/app/.git/CHERRY_PICK_HEAD",
            "/code/app/.git/REVERT_HEAD",
            "/code/app/.git/rebase-merge",
            "/code/app/.git/rebase-merge/msgnum",
            "/code/app/.git/rebase-apply/next",
            "/code/app/.git/sequencer/todo",
            "/code/app/.git/MERGE_MSG",
        ] {
            assert_eq!(classify(&set, path), Some(Change::Operation), "{path}");
        }
    }

    #[test]
    fn objects_logs_and_lock_files_are_ignored() {
        let set = plain();
        for path in [
            "/code/app/.git/objects/ab/cdef",
            "/code/app/.git/logs/HEAD",
            "/code/app/.git/index.lock",
            "/code/app/.git/refs/heads/main.lock",
            "/code/app/.git/HEAD.lock",
        ] {
            assert_eq!(classify(&set, path), None, "{path}");
        }
    }

    #[test]
    fn other_git_dir_files_are_ignored() {
        let set = plain();
        for path in [
            "/code/app/.git/config",
            "/code/app/.git/FETCH_HEAD",
            "/code/app/.git/COMMIT_EDITMSG",
            "/code/app/.git",
        ] {
            assert_eq!(classify(&set, path), None, "{path}");
        }
    }

    #[test]
    fn paths_outside_the_watch_set_are_ignored() {
        assert_eq!(classify(&plain(), "/code/other/file.txt"), None);
        assert_eq!(classify(&plain(), "/code/app-other/file.txt"), None);
    }

    #[test]
    fn a_linked_worktree_reads_its_own_git_dir_and_shared_refs() {
        let set = repo(
            "/code/app-feature",
            "/code/app/.git/worktrees/app-feature",
            "/code/app/.git",
        );
        let git_dir = "/code/app/.git/worktrees/app-feature";
        assert_eq!(
            classify(&set, &format!("{git_dir}/HEAD")),
            Some(Change::Refs)
        );
        assert_eq!(
            classify(&set, &format!("{git_dir}/index")),
            Some(Change::Index)
        );
        assert_eq!(
            classify(&set, &format!("{git_dir}/MERGE_HEAD")),
            Some(Change::Operation)
        );
        // A branch moved from another worktree.
        assert_eq!(
            classify(&set, "/code/app/.git/refs/heads/main"),
            Some(Change::Refs)
        );
        // The main worktree's own index, markers and other worktrees are not ours.
        assert_eq!(classify(&set, "/code/app/.git/index"), None);
        assert_eq!(classify(&set, "/code/app/.git/MERGE_HEAD"), None);
        assert_eq!(classify(&set, "/code/app/.git/worktrees/other/index"), None);
        assert_eq!(
            classify(&set, "/code/app-feature/src/lib.rs"),
            Some(Change::WorkingTree)
        );
    }

    #[test]
    fn windows_paths_with_backslashes_match_forward_slash_repo_paths() {
        let set = repo("C:/code/app", "C:/code/app/.git", "C:/code/app/.git");
        assert_eq!(
            classify(&set, r"C:\code\app\.git\index"),
            Some(Change::Index)
        );
        assert_eq!(
            classify(&set, r"\\?\C:\code\app\src\a.rs"),
            Some(Change::WorkingTree)
        );
    }

    #[cfg(windows)]
    #[test]
    fn windows_paths_compare_without_case() {
        let set = repo("C:/Code/App", "C:/Code/App/.git", "C:/Code/App/.git");
        assert_eq!(classify(&set, r"c:\code\app\.git\HEAD"), Some(Change::Refs));
    }

    #[test]
    fn changes_merge_into_one_burst() {
        let mut changes = RepoChanges::default();
        assert!(changes.is_empty());
        changes.add(Change::Index);
        changes.add(Change::WorkingTree);
        changes.add(Change::Index);
        assert_eq!(
            changes,
            RepoChanges {
                index: true,
                working_tree: true,
                ..RepoChanges::default()
            }
        );
        assert!(!changes.is_empty());
    }
}
