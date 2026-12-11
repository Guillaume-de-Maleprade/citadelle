//! Reading the `[settings]` table of the user file (spec §5.2).

use std::ops::Range;

use toml_edit::{Table, Value};

use super::{Parser, Result};
use crate::model::{GraphGlow, GraphWidth, HistoryStyle, SettingsEntry, Theme, TimeFormat};

impl Parser<'_> {
    pub(super) fn settings(&self, table: &Table) -> Result<SettingsEntry> {
        let mut settings = SettingsEntry::default();
        for (key, item) in table.iter() {
            let setting = Setting {
                parser: self,
                key,
                span: table.key(key).and_then(|k| k.span()),
                value: item.as_value(),
            };
            match key {
                "theme" => settings.theme = Some(setting.choice(&Theme::ALL, Theme::as_str)?),
                "ai_actions" => settings.ai_actions = Some(setting.bool()?),
                "time_format" => {
                    settings.time_format =
                        Some(setting.choice(&TimeFormat::ALL, TimeFormat::as_str)?);
                }
                "history_style" => {
                    settings.history_style =
                        Some(setting.choice(&HistoryStyle::ALL, HistoryStyle::as_str)?);
                }
                "graph" => settings.graph = Some(setting.bool()?),
                "graph_width" => {
                    settings.graph_width =
                        Some(setting.choice(&GraphWidth::ALL, GraphWidth::as_str)?);
                }
                "graph_glow" => {
                    settings.graph_glow = Some(setting.choice(&GraphGlow::ALL, GraphGlow::as_str)?);
                }
                "collapse_merges" => settings.collapse_merges = Some(setting.bool()?),
                "branch_tree_per_repo" => settings.branch_tree_per_repo = Some(setting.bool()?),
                "group_worktree_tabs" => settings.group_worktree_tabs = Some(setting.bool()?),
                other => {
                    return Err(
                        self.error(setting.span, format!("settings: unknown key \"{other}\""))
                    );
                }
            }
        }
        Ok(settings)
    }
}

/// One `key = value` line of `[settings]`.
struct Setting<'p, 'a> {
    parser: &'p Parser<'a>,
    key: &'p str,
    span: Option<Range<usize>>,
    value: Option<&'p Value>,
}

impl Setting<'_, '_> {
    fn error(&self, message: impl std::fmt::Display) -> crate::error::ConfigError {
        self.parser.error(
            self.span.clone(),
            format!("settings: {}: {message}", self.key),
        )
    }

    fn bool(&self) -> Result<bool> {
        self.value
            .and_then(Value::as_bool)
            .ok_or_else(|| self.error("expected true or false"))
    }

    /// One of `all`, written as its `name`.
    fn choice<T: Copy>(&self, all: &[T], name: fn(T) -> &'static str) -> Result<T> {
        let names: Vec<String> = all
            .iter()
            .map(|&value| format!("\"{}\"", name(value)))
            .collect();
        let expected = match names.split_last() {
            Some((last, rest)) if !rest.is_empty() => {
                format!("expected {} or {last}", rest.join(", "))
            }
            _ => format!("expected {}", names.join("")),
        };
        let text = self
            .value
            .and_then(Value::as_str)
            .ok_or_else(|| self.error(&expected))?;
        all.iter()
            .copied()
            .find(|&value| name(value) == text)
            .ok_or_else(|| self.error(format!("unknown \"{text}\", {expected}")))
    }
}
