//! Every call to `git` (spec §3).

mod error;
mod log;
pub mod process;
mod repo;
mod version;

pub use error::GitError;
pub use log::{Commit, RefChip};
pub use repo::Repo;
pub use version::{GitVersion, check_git};
