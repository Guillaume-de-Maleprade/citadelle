//! Every call to `git` (spec §3).

mod branch_tree;
mod collapse;
mod details;
mod diff;
mod error;
mod fingerprint;
mod head;
mod history;
mod log;
mod operation;
mod patch;
pub mod process;
mod repo;
pub mod run;
mod scope;
mod status;
mod trash;
mod version;
pub mod watch;
mod worktree;
mod zones;

pub use branch_tree::{BranchTree, Stash, TreeRef, TreeRefKind, TreeWrite};
pub use collapse::SideChain;
pub use details::{CommitDetails, Signature};
pub use diff::{BinarySizes, DiffLine, FileDiff, FileStatus, Hunk, LineKind};
pub use error::GitError;
pub use history::{FileCount, QuickPage};
pub use log::{Commit, RefChip};
pub use operation::{
    Markers, Operation, OperationKind, OperationRun, OperationStep, Step, StoppedAt,
};
pub use repo::{HeadState, Repo};
pub use scope::{HistoryOrder, HistoryScope};
pub use status::WorkingDirCounts;
pub use trash::{Trash, recycle};
pub use version::{GitVersion, check_git};
pub use worktree::{NewWorktree, Removal, Worktree};
pub use zones::{ConflictedFile, HunkPick, WorkingDirChanges, Zone, ZoneFile};
