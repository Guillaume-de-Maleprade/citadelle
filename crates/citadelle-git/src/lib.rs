//! Every call to `git` (spec §3).

mod details;
mod diff;
mod error;
mod log;
mod patch;
pub mod process;
mod repo;
pub mod run;
mod scope;
mod status;
mod trash;
mod version;
pub mod watch;
mod zones;

pub use details::{CommitDetails, Signature};
pub use diff::{BinarySizes, DiffLine, FileDiff, FileStatus, Hunk, LineKind};
pub use error::GitError;
pub use log::{Commit, RefChip};
pub use repo::{HeadState, Repo};
pub use scope::HistoryScope;
pub use status::WorkingDirCounts;
pub use trash::{Trash, recycle};
pub use version::{GitVersion, check_git};
pub use zones::{HunkPick, WorkingDirChanges, Zone, ZoneFile};
