//! The updater's shipped settings, as `tauri.conf.json` sets them (#198).

use serde_json::Value;

fn updater() -> Value {
    let config: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    config["plugins"]["updater"].clone()
}

#[test]
fn updates_come_from_this_repos_latest_release() {
    assert_eq!(
        updater()["endpoints"],
        serde_json::json!([
            "https://github.com/Guillaume-de-Maleprade/citadelle/releases/latest/download/latest.json"
        ])
    );
}

#[test]
fn updates_must_be_signed_by_the_release_key() {
    // The key posted on #195; the private half signs the release builds.
    let pubkey = updater()["pubkey"].as_str().unwrap().to_owned();
    let decoded = decode_base64(&pubkey);
    assert!(
        decoded.starts_with("untrusted comment: minisign public key: B8B10CA941E74C2D\n"),
        "{decoded}"
    );
}

#[test]
fn the_shipped_config_never_allows_plain_http() {
    let updater = updater();
    for flag in [
        "dangerousInsecureTransportProtocol",
        "dangerousAcceptInvalidCerts",
        "dangerousAcceptInvalidHostnames",
    ] {
        assert!(updater.get(flag).is_none(), "{flag} is set: {updater}");
    }
}

#[test]
fn the_installer_runs_passively() {
    assert_eq!(updater()["windows"]["installMode"], "passive");
}

/// Standard base64, enough for the key: no crate for one test.
fn decode_base64(text: &str) -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut bits = 0u32;
    let mut count = 0;
    let mut bytes = Vec::new();
    for c in text.bytes().filter(|&c| c != b'=') {
        let value = ALPHABET.iter().position(|&a| a == c).expect("base64") as u32;
        bits = (bits << 6) | value;
        count += 6;
        if count >= 8 {
            count -= 8;
            bytes.push((bits >> count) as u8);
            bits &= (1 << count) - 1;
        }
    }
    String::from_utf8(bytes).unwrap()
}
