//! Every call to `git` (spec §3).

mod error;
mod log;
pub mod process;
mod repo;
pub mod run;
mod scope;
mod status;
mod version;

pub use error::GitError;
pub use log::{Commit, RefChip};
pub use repo::Repo;
pub use scope::HistoryScope;
pub use status::WorkingDirCounts;
pub use version::{GitVersion, check_git};
