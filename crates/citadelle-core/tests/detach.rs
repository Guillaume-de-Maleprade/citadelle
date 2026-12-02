//! The `detach` field (spec §6.1): a detached action keeps no output and is
//! never stopped, so it can't fill the commit box, time out or be an AI action.

use citadelle_core::{ConfigSet, Trust};

const USER: &str = "C:/Users/me/AppData/Roaming/Citadelle/config.toml";
const REPO: &str = "C:/code/app/.citadelle.toml";

const CODE: &str = r#"
[[action]]
id = "open-in-code"
label = "Open in VS Code"
command = "code ${repo}"
detach = true
"#;

#[test]
fn an_action_is_detached_only_when_it_says_so() {
    let mut set = ConfigSet::with_builtins(Vec::new());
    set.load_user(
        USER,
        Some(&format!(
            "{CODE}\n[[action]]\nid = \"push\"\nlabel = \"Push\"\ncommand = \"git push\"\n"
        )),
    )
    .unwrap();

    let actions = set.actions();
    assert!(actions[0].detach);
    assert!(!actions[1].detach);
}

#[test]
fn detach_with_a_field_that_needs_the_run_followed_is_a_config_error() {
    let cases = [
        (
            "detach = true\noutput = \"message\"\n",
            "output: A detached action keeps no output, so it can't fill the commit box",
        ),
        (
            "detach = true\ntimeout = 30\n",
            "timeout: A detached action is never stopped, so it has no timeout",
        ),
        (
            "detach = true\nai = true\n",
            "ai: An AI action can't be detached",
        ),
        ("detach = \"yes\"\n", "detach: expected true or false"),
    ];
    for (fields, expected) in cases {
        let text = format!("[[action]]\nid = \"a\"\nlabel = \"A\"\ncommand = \"x\"\n{fields}");
        let mut set = ConfigSet::with_builtins(Vec::new());
        let error = set.load_user(USER, Some(&text)).unwrap_err().to_string();
        assert!(
            error.ends_with(&format!("action \"a\": {expected}")),
            "for:\n{text}\ngot: {error}"
        );
    }
}

#[test]
fn an_override_can_not_detach_an_action_with_a_timeout() {
    let mut set = ConfigSet::with_builtins(Vec::new());
    set.load_user(
        USER,
        Some("[[action]]\nid = \"a\"\nlabel = \"A\"\ncommand = \"x\"\ntimeout = 30\n"),
    )
    .unwrap();

    let error = set
        .load_repo(
            REPO,
            Some("[[action]]\nid = \"a\"\ndetach = true\n"),
            Trust::Trusted,
        )
        .unwrap_err()
        .to_string();

    assert!(
        error.ends_with(
            "action \"a\": detach: A detached action is never stopped, so it has no timeout"
        ),
        "got: {error}"
    );
}
