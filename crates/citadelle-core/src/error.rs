//! The one error text for a config file that fails to load (spec §5.5). The
//! app's toast and Run log, `citadelle check` and MCP refusals all show it.

use std::fmt;

/// Which rule a rejected file broke.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ConfigErrorKind {
    /// The TOML is not well-formed.
    Parse,
    /// Well-formed TOML that breaks a config rule.
    Config,
}

/// A config file rejected whole. `Display` gives the shared error text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConfigError {
    pub kind: ConfigErrorKind,
    /// The file as named in the text.
    pub file: String,
    /// 1-based line of the problem.
    pub line: usize,
    text: String,
}

impl ConfigError {
    /// A parse error at byte `offset` of `source`: `file:line:column`, the line
    /// with a caret under the problem, then the parser's message.
    pub(crate) fn parse(file: &str, source: &str, offset: usize, message: &str) -> Self {
        let (line, column) = line_and_column(source, offset);
        let line_text = source.lines().nth(line - 1).unwrap_or("");
        let gutter = line.to_string();
        let caret_pad = line_text
            .chars()
            .take(column - 1)
            .map(|c| if c == '\t' { '\t' } else { ' ' })
            .collect::<String>();
        let text = format!(
            "{file}:{line}:{column}\n{gutter} | {line_text}\n{blank} | {caret_pad}^\n{message}",
            blank = " ".repeat(gutter.len()),
            message = message.trim_end(),
        );
        Self {
            kind: ConfigErrorKind::Parse,
            file: file.to_owned(),
            line,
            text,
        }
    }

    /// A config error: `file:line: <what>: <what's wrong>`, where `what` names
    /// the action and field (`action "push": places`) or the setting.
    pub(crate) fn config(file: &str, line: usize, message: impl fmt::Display) -> Self {
        Self {
            kind: ConfigErrorKind::Config,
            file: file.to_owned(),
            line,
            text: format!("{file}:{line}: {message}"),
        }
    }
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.text)
    }
}

impl std::error::Error for ConfigError {}

/// 1-based line and column (in characters) of byte `offset`.
pub(crate) fn line_and_column(source: &str, offset: usize) -> (usize, usize) {
    let offset = offset.min(source.len());
    let before = &source[..floor_char_boundary(source, offset)];
    let line = before.matches('\n').count() + 1;
    let line_start = before.rfind('\n').map_or(0, |i| i + 1);
    let column = before[line_start..].chars().count() + 1;
    (line, column)
}

fn floor_char_boundary(source: &str, mut offset: usize) -> usize {
    while !source.is_char_boundary(offset) {
        offset -= 1;
    }
    offset
}
