//! Shortcut string syntax (spec §22.3). A malformed string is a warning, not
//! an error: the caller drops the shortcut and the file still loads.

const NAMED_KEYS: &[&str] = &[
    "enter",
    "space",
    "up",
    "down",
    "left",
    "right",
    "home",
    "end",
    "delete",
    "backspace",
];

/// Why `text` is not a valid shortcut, or `None` when it is.
pub(crate) fn problem(text: &str) -> Option<String> {
    let parts: Vec<&str> = text.split('+').collect();
    let (key, modifiers) = parts.split_last()?;
    let mut seen: Vec<&str> = Vec::new();
    for modifier in modifiers {
        if !matches!(*modifier, "ctrl" | "alt" | "shift") {
            return Some(format!("unknown modifier \"{modifier}\""));
        }
        if seen.contains(modifier) {
            return Some(format!("\"{modifier}\" is repeated"));
        }
        seen.push(modifier);
    }
    let function_key = is_function_key(key);
    let valid_key = function_key
        || NAMED_KEYS.contains(key)
        || (key.chars().count() == 1
            && key
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c.is_ascii_punctuation()));
    if !valid_key {
        return Some(format!("unknown key \"{key}\""));
    }
    if !function_key && !seen.iter().any(|m| matches!(*m, "ctrl" | "alt")) {
        return Some("needs Ctrl or Alt, or must be F1 to F12".to_owned());
    }
    None
}

fn is_function_key(key: &str) -> bool {
    key.strip_prefix('f')
        .and_then(|n| n.parse::<u8>().ok())
        .is_some_and(|n| (1..=12).contains(&n))
        && !key[1..].starts_with('0')
}

#[cfg(test)]
mod tests {
    use super::problem;

    #[test]
    fn accepts_the_spec_syntax() {
        for ok in [
            "ctrl+shift+u",
            "alt+1",
            "f5",
            "shift+f12",
            "ctrl+enter",
            "ctrl+,",
        ] {
            assert_eq!(problem(ok), None, "{ok}");
        }
    }

    #[test]
    fn rejects_malformed_strings() {
        assert_eq!(
            problem("shift+u").as_deref(),
            Some("needs Ctrl or Alt, or must be F1 to F12")
        );
        assert_eq!(problem("ctrl+K").as_deref(), Some("unknown key \"K\""));
        assert_eq!(
            problem("cmd+k").as_deref(),
            Some("unknown modifier \"cmd\"")
        );
        assert_eq!(
            problem("ctrl+ctrl+k").as_deref(),
            Some("\"ctrl\" is repeated")
        );
        assert_eq!(problem("f13").as_deref(), Some("unknown key \"f13\""));
        assert_eq!(problem("ctrl+").as_deref(), Some("unknown key \"\""));
    }
}
