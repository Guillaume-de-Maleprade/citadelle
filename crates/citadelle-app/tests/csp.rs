//! The WebView's content security policy, as `tauri.conf.json` sets it (#193).

use serde_json::Value;

fn security() -> Value {
    let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    config["app"]["security"].clone()
}

/// The sources one directive allows, split on whitespace.
fn sources(directive: &str) -> Vec<String> {
    let csp = &security()["csp"];
    let value = csp[directive]
        .as_str()
        .unwrap_or_else(|| panic!("the policy has no {directive} directive: {csp}"));
    value.split_whitespace().map(str::to_owned).collect()
}

#[test]
fn everything_falls_back_to_the_apps_own_origin() {
    assert_eq!(sources("default-src"), ["'self'"]);
}

#[test]
fn scripts_load_only_from_the_app_itself() {
    assert_eq!(sources("script-src"), ["'self'"]);
}

#[test]
fn ipc_reaches_the_backend() {
    let connect = sources("connect-src");
    for source in ["'self'", "ipc:", "http://ipc.localhost"] {
        assert!(
            connect.iter().any(|s| s == source),
            "connect-src lacks {source}"
        );
    }
}

#[test]
fn snippets_and_component_styles_may_inject_style_elements() {
    assert!(sources("style-src").iter().any(|s| s == "'unsafe-inline'"));
    // Tauri hashes the bundle's inline styles into style-src by default, and a
    // hash makes the browser ignore 'unsafe-inline'.
    let untouched = &security()["dangerousDisableAssetCspModification"];
    assert!(
        untouched
            .as_array()
            .is_some_and(|list| list.iter().any(|d| d == "style-src")),
        "Tauri would add hashes to style-src: {untouched}"
    );
}

#[test]
fn tauri_hashes_the_inline_scripts_into_script_src() {
    // index.html's inline theme and stylesheet-loader scripts run only
    // because Tauri adds their hashes to script-src; `true` would turn that
    // off for every directive.
    let untouched = &security()["dangerousDisableAssetCspModification"];
    assert!(
        untouched
            .as_array()
            .is_some_and(|list| list.iter().all(|d| d != "script-src")),
        "Tauri would leave script-src without the inline scripts' hashes: {untouched}"
    );
}

#[test]
fn no_directive_allows_a_remote_host() {
    let csp = security()["csp"].clone();
    let directives = csp.as_object().expect("the policy is a directive map");
    for (directive, value) in directives {
        for source in value.as_str().unwrap().split_whitespace() {
            let remote = source.starts_with("http") && !source.ends_with(".localhost");
            assert!(!remote && source != "*", "{directive} allows {source}");
        }
    }
}
