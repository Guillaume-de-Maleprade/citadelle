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

/// The folder named by a launch's arguments (the program first), resolved
/// against the launch's working folder `cwd`; `None` without one.
pub fn requested_path<S: AsRef<str>>(args: &[S], cwd: &Path) -> Option<String> {
    let path = args.get(1)?.as_ref();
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
    fn a_flag_is_not_a_path() {
        assert_eq!(
            requested_path(&["citadelle-app", "--flag"], Path::new("/work")),
            None
        );
    }
}
