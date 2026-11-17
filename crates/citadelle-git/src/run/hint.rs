//! Sign-in hints (spec §9.5): a failed run's stderr checked against known
//! English sign-in messages, together with the remote URL's scheme.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SignInKind {
    /// The toast offers Copy command.
    Ssh,
    Https,
}

/// The line added to a failed run's toast and Run log entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignInHint {
    pub kind: SignInKind,
    pub text: String,
}

const SSH_MESSAGES: [&str; 2] = [
    "Host key verification failed",
    "Permission denied (publickey)",
];
const HTTPS_MESSAGES: [&str; 2] = ["Authentication failed", "terminal prompts disabled"];

/// The hint for a failed run, when its stderr holds a known sign-in message
/// of the same kind as `remote_url`'s scheme.
pub fn sign_in_hint(stderr: &str, remote_url: Option<&str>) -> Option<SignInHint> {
    let (kind, host) = remote(remote_url?)?;
    let messages = match kind {
        SignInKind::Ssh => &SSH_MESSAGES,
        SignInKind::Https => &HTTPS_MESSAGES,
    };
    if !messages.iter().any(|message| stderr.contains(message)) {
        return None;
    }
    let text = match kind {
        SignInKind::Ssh => format!(
            "SSH sign-in to {host} needs input or a key: run the command once in a terminal"
        ),
        SignInKind::Https => format!(
            "HTTPS sign-in to {host} failed: Git Credential Manager was closed or rejected the credentials."
        ),
    };
    Some(SignInHint { kind, text })
}

/// The sign-in kind and host of a remote URL; `None` for other schemes
/// (a local path, `file://`, `git://`).
fn remote(url: &str) -> Option<(SignInKind, &str)> {
    if let Some((scheme, rest)) = url.split_once("://") {
        let kind = match scheme {
            "ssh" | "git+ssh" | "ssh+git" => SignInKind::Ssh,
            "https" | "http" => SignInKind::Https,
            _ => return None,
        };
        let authority = rest.split('/').next()?;
        let host = authority.rsplit('@').next()?;
        let host = host.split(':').next()?;
        return (!host.is_empty()).then_some((kind, host));
    }
    // scp-like `[user@]host:path`; a Windows drive (`C:/…`) is a local path.
    let (authority, _) = url.split_once(':')?;
    let host = authority.rsplit('@').next()?;
    (host.len() > 1 && !host.contains(['/', '\\'])).then_some((SignInKind::Ssh, host))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_ssh_host_key_failure_on_an_scp_style_remote_names_the_host() {
        let hint = sign_in_hint(
            "Host key verification failed.\nfatal: Could not read from remote repository.",
            Some("git@github.com:me/repo.git"),
        );
        assert_eq!(
            hint,
            Some(SignInHint {
                kind: SignInKind::Ssh,
                text: "SSH sign-in to github.com needs input or a key: run the command once in a terminal"
                    .to_owned(),
            })
        );
    }

    #[test]
    fn a_missing_ssh_key_on_an_ssh_url_names_the_host() {
        let hint = sign_in_hint(
            "git@gitlab.example.com: Permission denied (publickey).",
            Some("ssh://git@gitlab.example.com:2222/team/repo.git"),
        );
        assert_eq!(hint.map(|h| h.kind), Some(SignInKind::Ssh));
        let hint = sign_in_hint(
            "Permission denied (publickey).",
            Some("ssh://git@gitlab.example.com:2222/team/repo.git"),
        )
        .unwrap();
        assert!(
            hint.text
                .starts_with("SSH sign-in to gitlab.example.com needs")
        );
    }

    #[test]
    fn an_https_authentication_failure_names_the_host() {
        let hint = sign_in_hint(
            "remote: Invalid username or token.\nfatal: Authentication failed for 'https://github.com/me/repo.git/'",
            Some("https://me@github.com/me/repo.git"),
        );
        assert_eq!(
            hint,
            Some(SignInHint {
                kind: SignInKind::Https,
                text: "HTTPS sign-in to github.com failed: Git Credential Manager was closed or rejected the credentials."
                    .to_owned(),
            })
        );
    }

    #[test]
    fn disabled_terminal_prompts_on_https_is_a_sign_in_failure() {
        let hint = sign_in_hint(
            "fatal: could not read Username for 'https://example.org': terminal prompts disabled",
            Some("https://example.org:8443/repo.git"),
        );
        assert!(
            hint.unwrap()
                .text
                .starts_with("HTTPS sign-in to example.org failed")
        );
    }

    #[test]
    fn a_message_that_does_not_match_the_remote_scheme_gives_no_hint() {
        assert_eq!(
            sign_in_hint(
                "Permission denied (publickey).",
                Some("https://github.com/me/repo.git")
            ),
            None
        );
        assert_eq!(
            sign_in_hint(
                "fatal: Authentication failed",
                Some("git@github.com:me/repo.git")
            ),
            None
        );
    }

    #[test]
    fn other_failures_and_missing_remotes_give_no_hint() {
        assert_eq!(
            sign_in_hint(
                "error: failed to push some refs",
                Some("git@github.com:me/repo.git")
            ),
            None
        );
        assert_eq!(sign_in_hint("Host key verification failed.", None), None);
    }
}
