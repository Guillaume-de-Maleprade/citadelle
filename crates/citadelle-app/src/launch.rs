//! Opening the app on a repo from outside (spec §28.2): `citadelle-app <path>`
//! at startup, or the path a second launch forwards through the
//! single-instance plugin while the app runs.

use std::path::Path;
use std::sync::Mutex;

/// The frontend listens for this event: open the repo at the payload path.
pub const OPEN_PATH_EVENT: &str = "open-path";

/// The path the app was started on, until the frontend takes it.
#[derive(Default)]
pub struct LaunchPath(pub Mutex<Option<String>>);

/// The startup option that bypasses CSS snippets for one session, a recovery
/// path when a snippet makes the window unusable; saved choices stay as they are.
pub const BYPASS_SNIPPETS: &str = "--no-snippets";

/// Whether a launch's arguments ask for the snippet bypass.
pub fn bypasses_snippets<S: AsRef<str>>(args: &[S]) -> bool {
    args.iter()
        .skip(1)
        .any(|arg| arg.as_ref() == BYPASS_SNIPPETS)
}

/// The folder named by a launch's arguments (the program first), resolved
/// against the launch's working folder `cwd`; `None` without one. The
/// snippet bypass may come before or after it.
pub fn requested_path<S: AsRef<str>>(args: &[S], cwd: &Path) -> Option<String> {
    let path = args
        .iter()
        .skip(1)
        .map(AsRef::as_ref)
        .find(|arg| *arg != BYPASS_SNIPPETS)?;
    if path.is_empty() || path.starts_with('-') {
        return None;
    }
    Some(cwd.join(path).display().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_argument_means_no_path() {
        assert_eq!(
            requested_path(&["citadelle-app"], Path::new("C:/work")),
            None
        );
    }

    #[test]
    fn a_relative_path_resolves_against_the_launch_folder() {
        let path = requested_path(&["citadelle-app", "repo"], Path::new("/work")).unwrap();
        assert_eq!(Path::new(&path), Path::new("/work").join("repo"));
    }

    #[test]
    fn an_absolute_path_is_kept() {
        let absolute = std::env::temp_dir();
        let arg = absolute.display().to_string();
        let path = requested_path(&["citadelle-app", &arg], Path::new("/work")).unwrap();
        assert_eq!(Path::new(&path), absolute);
    }

    #[test]
    fn the_snippet_bypass_flag_goes_with_or_without_a_path() {
        let args = ["citadelle-app", BYPASS_SNIPPETS, "repo"];
        assert!(bypasses_snippets(&args));
        let path = requested_path(&args, Path::new("/work")).unwrap();
        assert_eq!(Path::new(&path), Path::new("/work").join("repo"));
        let args = ["citadelle-app", "repo", BYPASS_SNIPPETS];
        assert!(bypasses_snippets(&args));
        assert!(requested_path(&args, Path::new("/work")).is_some());
        assert!(bypasses_snippets(&["citadelle-app", BYPASS_SNIPPETS]));
        assert!(!bypasses_snippets(&["citadelle-app", "repo"]));
        assert_eq!(
            requested_path(&["citadelle-app", BYPASS_SNIPPETS], Path::new("/work")),
            None
        );
    }

    #[test]
    fn a_flag_is_not_a_path() {
        assert_eq!(
            requested_path(&["citadelle-app", "--flag"], Path::new("/work")),
            None
        );
    }
}
