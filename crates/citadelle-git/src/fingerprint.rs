//! The repo fingerprint (spec §23.6): a cheap hash of what the views show,
//! for the fingerprint gate and window focus.

use std::path::Path;

use crate::process::{git, run};
use crate::status;
use crate::{GitError, Repo};

impl Repo {
    /// A hash of what the views show (spec §23.6): the refs and HEAD, the
    /// index's content, git status, the size and time of each file it lists,
    /// the repo config and the operation markers. Gitignored files and an
    /// index rewritten with the same content leave it unchanged. Equal fingerprints mean a full
    /// refresh would read the same views. Two git calls, run at once.
    pub fn fingerprint(&self) -> Result<String, GitError> {
        use std::hash::{Hash, Hasher};
        let (refs, status) = std::thread::scope(|scope| {
            let refs = scope.spawn(|| {
                run(git(self.root.as_ref())
                    .args(["for-each-ref", "--format=%(objectname) %(refname)"]))
            });
            let status = scope.spawn(|| run(git(self.root.as_ref()).args(status::ARGS)));
            let join = |handle: std::thread::ScopedJoinHandle<'_, _>| {
                handle.join().expect("git read thread panicked")
            };
            (join(refs), join(status))
        });
        let (refs, status) = (refs?, status?);
        let mut hasher = std::hash::DefaultHasher::new();
        refs.hash(&mut hasher);
        status.hash(&mut hasher);
        let stamp = |path: &Path, hasher: &mut std::hash::DefaultHasher| {
            let meta = std::fs::metadata(path).ok();
            meta.as_ref().map(std::fs::Metadata::len).hash(hasher);
            meta.and_then(|meta| meta.modified().ok()).hash(hasher);
        };
        let git_dir = Path::new(&self.git_dir);
        let common_dir = Path::new(&self.common_dir);
        std::fs::read(git_dir.join("HEAD")).ok().hash(&mut hasher);
        index_checksum(&git_dir.join("index")).hash(&mut hasher);
        stamp(&common_dir.join("config"), &mut hasher);
        let markers = &self.markers;
        for marker in [
            &markers.merge_head,
            &markers.cherry_pick_head,
            &markers.revert_head,
            &markers.rebase_merge,
            &markers.rebase_apply,
            &markers.sequencer,
            &markers.merge_msg,
        ] {
            stamp(marker, &mut hasher);
        }
        // Porcelain v1 -z: `XY path`, a rename or copy followed by its old path.
        let root: &Path = self.root.as_ref();
        let mut fields = status.split(|&byte| byte == 0).filter(|f| !f.is_empty());
        while let Some(entry) = fields.next() {
            if entry.len() > 3 {
                let path = String::from_utf8_lossy(&entry[3..]);
                stamp(&root.join(path.as_ref()), &mut hasher);
            }
            if entry
                .iter()
                .take(2)
                .any(|status| matches!(status, b'R' | b'C'))
            {
                fields.next();
            }
        }
        Ok(format!("{:016x}", hasher.finish()))
    }
}

/// What the index holds, read cheaply: git ends the file with a hash of its
/// content (SHA-1 or SHA-256), so the last 32 bytes change exactly when the
/// content does. With `index.skipHash` that hash is zeros, and the whole file
/// stands in. `None` when there is no index.
fn index_checksum(path: &Path) -> Option<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    const TAIL: u64 = 32;
    let mut file = std::fs::File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    file.seek(SeekFrom::Start(len.saturating_sub(TAIL))).ok()?;
    let mut tail = Vec::new();
    file.read_to_end(&mut tail).ok()?;
    if tail.len() < 20 || tail[tail.len() - 20..].iter().all(|&byte| byte == 0) {
        return std::fs::read(path).ok();
    }
    Some(tail)
}
