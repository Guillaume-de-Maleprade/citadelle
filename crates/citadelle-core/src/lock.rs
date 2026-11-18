//! A lock file next to a file being saved (spec §5.4): `<file>.lock`, taken
//! with `create_new` so it holds across processes (the app, the CLI and the
//! MCP server), waited on for up to 2 s, removed on drop.

use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

const LOCK_WAIT: Duration = Duration::from_secs(2);
pub(crate) const RETRY_EVERY: Duration = Duration::from_millis(50);

pub(crate) struct Lock(PathBuf);

impl Lock {
    /// Takes `<target>.lock`; fails with `AlreadyExists` after waiting 2 s.
    pub(crate) fn take(target: &Path) -> io::Result<Self> {
        let mut lock = target.as_os_str().to_owned();
        lock.push(".lock");
        let lock = PathBuf::from(lock);
        let start = Instant::now();
        loop {
            match OpenOptions::new().write(true).create_new(true).open(&lock) {
                Ok(_) => return Ok(Lock(lock)),
                Err(error)
                    if error.kind() == ErrorKind::AlreadyExists && start.elapsed() < LOCK_WAIT =>
                {
                    thread::sleep(RETRY_EVERY);
                }
                Err(error) => return Err(error),
            }
        }
    }
}

impl Drop for Lock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
