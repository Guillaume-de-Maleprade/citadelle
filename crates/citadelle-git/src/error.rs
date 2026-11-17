/// A failed git call.
#[derive(Debug, thiserror::Error)]
pub enum GitError {
    #[error("Not a Git repo: {0}")]
    NotARepo(String),
    /// Git ran and failed; holds git's own message.
    #[error("{0}")]
    Failed(String),
    #[error("Could not run git: {0}")]
    Spawn(#[from] std::io::Error),
}
