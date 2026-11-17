//! Every call to `git` (spec §3).

mod error;
mod log;
mod process;
mod repo;
mod scope;
mod version;

pub use error::GitError;
pub use log::{Commit, RefChip};
pub use repo::Repo;
pub use scope::HistoryScope;
pub use version::{GitVersion, check_git};
