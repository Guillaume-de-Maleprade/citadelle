/// The startup check (spec §3), given `git --version`'s output or `None` when
/// git could not be run. The error is the message the window shows.
pub(crate) fn check(output: Option<&str>) -> Result<GitVersion, String> {
    let output = output.map(str::trim);
    match output.and_then(GitVersion::parse) {
        Some(version) if version.is_supported() => Ok(version),
        _ => Err(format!(
            "Citadelle needs Git 2.40 or newer on PATH. Found: {}",
            output.filter(|o| !o.is_empty()).unwrap_or("no git")
        )),
    }
}

/// Runs `git --version` and checks it (spec §3).
pub fn check_git() -> Result<GitVersion, String> {
    let output =
        crate::process::run(crate::process::git(&std::env::temp_dir()).arg("--version")).ok();
    check(output.as_deref().map(String::from_utf8_lossy).as_deref())
}

/// A git version as printed by `git --version`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct GitVersion {
    pub major: u32,
    pub minor: u32,
    pub patch: u32,
}

impl GitVersion {
    pub fn parse(output: &str) -> Option<GitVersion> {
        let number = output.trim().strip_prefix("git version ")?;
        let number = number.split_whitespace().next()?;
        let mut parts = number.split('.').map(|part| part.parse::<u32>().ok());
        Some(GitVersion {
            major: parts.next()??,
            minor: parts.next()??,
            patch: parts.next().flatten().unwrap_or(0),
        })
    }

    /// Citadelle needs git 2.40 or newer (spec §3).
    pub fn is_supported(self) -> bool {
        self >= GitVersion::MINIMUM
    }

    pub const MINIMUM: GitVersion = GitVersion {
        major: 2,
        minor: 40,
        patch: 0,
    };
}

impl std::fmt::Display for GitVersion {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}.{}.{}", self.major, self.minor, self.patch)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_supported_git_passes_the_check() {
        assert_eq!(
            check(Some("git version 2.40.1")),
            Ok(GitVersion {
                major: 2,
                minor: 40,
                patch: 1
            })
        );
    }

    #[test]
    fn an_old_git_fails_the_check_naming_what_was_found() {
        assert_eq!(
            check(Some("git version 2.39.5 (Apple Git-154)")),
            Err("Citadelle needs Git 2.40 or newer on PATH. Found: git version 2.39.5 (Apple Git-154)".to_owned())
        );
    }

    #[test]
    fn a_missing_git_fails_the_check() {
        assert_eq!(
            check(None),
            Err("Citadelle needs Git 2.40 or newer on PATH. Found: no git".to_owned())
        );
    }

    #[test]
    fn parses_git_for_windows_version() {
        assert_eq!(
            GitVersion::parse("git version 2.49.0.windows.1\n"),
            Some(GitVersion {
                major: 2,
                minor: 49,
                patch: 0
            })
        );
    }

    #[test]
    fn parses_version_with_trailing_vendor_text() {
        assert_eq!(
            GitVersion::parse("git version 2.39.5 (Apple Git-154)"),
            Some(GitVersion {
                major: 2,
                minor: 39,
                patch: 5
            })
        );
    }

    #[test]
    fn rejects_output_that_is_not_a_version() {
        assert_eq!(GitVersion::parse("'git' is not recognized"), None);
    }

    #[test]
    fn version_2_40_is_the_minimum() {
        let parse = |s| GitVersion::parse(s).unwrap();
        assert!(parse("git version 2.40.0").is_supported());
        assert!(parse("git version 3.0.0").is_supported());
        assert!(!parse("git version 2.39.9").is_supported());
    }
}
