//! Reading one config file into its entries, with the parse and config errors
//! of spec §5.5. A file either loads whole or is rejected whole.

use std::ops::Range;

use toml_edit::{Document, InlineTable, Item, Table, Value};

use crate::error::{ConfigError, line_and_column};
use crate::icons;
use crate::model::{
    Action, ActionEntry, ActionLayout, Confirm, GraphWidth, Input, InputKind, Layer, LayerFile,
    Output, Place, SettingsEntry, Theme, TimeFormat,
};
use crate::shortcut;

/// Variables every command may use, whatever its place (spec §6.2, §6.3).
pub(crate) const BUILT_IN_VARIABLES: &[&str] =
    &["repo", "head", "sha", "shas", "file", "files", "branch"];

pub(crate) const ACTION_KEYS: &[&str] = &[
    "id",
    "label",
    "description",
    "command",
    "places",
    "multi",
    "inputs",
    "confirm",
    "icon",
    "layout",
    "shortcut",
    "enabled",
    "output",
    "timeout",
    "ai",
];

/// Reads one file of `layer`, named `file` in error text. `lower` is the
/// effective action set of the layers below, which decides whether an entry is
/// an override or a new action.
pub fn parse_layer(
    file: &str,
    text: &str,
    layer: Layer,
    lower: &[Action],
) -> Result<LayerFile, ConfigError> {
    let document = Document::parse(text).map_err(|error| {
        let offset = error.span().map_or(0, |span| span.start);
        ConfigError::parse(file, text, offset, error.message())
    })?;
    Parser { file, text }.layer(document.as_table(), layer, lower)
}

struct Parser<'a> {
    file: &'a str,
    text: &'a str,
}

type Result<T, E = ConfigError> = std::result::Result<T, E>;

impl Parser<'_> {
    fn line(&self, span: Option<Range<usize>>) -> usize {
        span.map_or(1, |span| line_and_column(self.text, span.start).0)
    }

    fn error(&self, span: Option<Range<usize>>, message: impl std::fmt::Display) -> ConfigError {
        ConfigError::config(self.file, self.line(span), message)
    }

    fn layer(&self, root: &Table, layer: Layer, lower: &[Action]) -> Result<LayerFile> {
        let mut file = LayerFile::default();
        for (key, item) in root.iter() {
            let key_span = root.key(key).and_then(|k| k.span());
            match key {
                "settings" => {
                    if layer == Layer::Repo {
                        return Err(
                            self.error(key_span, "settings: the repo file can't set [settings]")
                        );
                    }
                    let Some(table) = item.as_table() else {
                        return Err(self.error(key_span, "settings: expected a [settings] table"));
                    };
                    file.settings = Some(self.settings(table)?);
                }
                "action" => {
                    let Some(tables) = item.as_array_of_tables() else {
                        return Err(self.error(key_span, "action: expected [[action]] tables"));
                    };
                    for table in tables.iter() {
                        let entry = self.action(table, lower, &file.actions, &mut file.warnings)?;
                        file.actions.push(entry);
                    }
                }
                other => return Err(self.error(key_span, format!("unknown key \"{other}\""))),
            }
        }
        Ok(file)
    }

    fn settings(&self, table: &Table) -> Result<SettingsEntry> {
        let mut settings = SettingsEntry::default();
        for (key, item) in table.iter() {
            let span = table.key(key).and_then(|k| k.span());
            let value = item.as_value();
            match key {
                "theme" => {
                    let name = value.and_then(Value::as_str).ok_or_else(|| {
                        self.error(
                            span.clone(),
                            "settings: theme: expected \"dark\" or \"light\"",
                        )
                    })?;
                    settings.theme = Some(Theme::from_name(name).ok_or_else(|| {
                        self.error(
                            span.clone(),
                            format!("settings: theme: unknown theme \"{name}\", expected \"dark\" or \"light\""),
                        )
                    })?);
                }
                "ai_actions" => {
                    settings.ai_actions =
                        Some(value.and_then(Value::as_bool).ok_or_else(|| {
                            self.error(span.clone(), "settings: ai_actions: expected true or false")
                        })?);
                }
                "time_format" => {
                    const EXPECTED: &str = "expected \"system\", \"24h\" or \"12h\"";
                    let name = value.and_then(Value::as_str).ok_or_else(|| {
                        self.error(span.clone(), format!("settings: time_format: {EXPECTED}"))
                    })?;
                    settings.time_format = Some(TimeFormat::from_name(name).ok_or_else(|| {
                        self.error(
                            span.clone(),
                            format!("settings: time_format: unknown \"{name}\", {EXPECTED}"),
                        )
                    })?);
                }
                "graph" => {
                    settings.graph = Some(value.and_then(Value::as_bool).ok_or_else(|| {
                        self.error(span.clone(), "settings: graph: expected true or false")
                    })?);
                }
                "collapse_merges" => {
                    settings.collapse_merges =
                        Some(value.and_then(Value::as_bool).ok_or_else(|| {
                            self.error(
                                span.clone(),
                                "settings: collapse_merges: expected true or false",
                            )
                        })?);
                }
                "graph_width" => {
                    const EXPECTED: &str = "expected \"per-row\" or \"fixed\"";
                    let name = value.and_then(Value::as_str).ok_or_else(|| {
                        self.error(span.clone(), format!("settings: graph_width: {EXPECTED}"))
                    })?;
                    settings.graph_width = Some(GraphWidth::from_name(name).ok_or_else(|| {
                        self.error(
                            span.clone(),
                            format!("settings: graph_width: unknown \"{name}\", {EXPECTED}"),
                        )
                    })?);
                }
                other => {
                    return Err(self.error(span, format!("settings: unknown key \"{other}\"")));
                }
            }
        }
        Ok(settings)
    }

    fn action(
        &self,
        table: &Table,
        lower: &[Action],
        earlier: &[ActionEntry],
        warnings: &mut Vec<String>,
    ) -> Result<ActionEntry> {
        let header = table.span();
        let line = self.line(header.clone());
        let id_value = table.get("id").and_then(Item::as_value);
        let Some(id) = id_value.and_then(Value::as_str) else {
            let span = table.key("id").and_then(|k| k.span()).or(header);
            return Err(self.error(span, "action: id: expected a string id"));
        };
        let field_error = |key: &str, message: &str| {
            let span = table.key(key).and_then(|k| k.span()).or(table.span());
            self.error(span, format!("action \"{id}\": {key}: {message}"))
        };

        let target = lower.iter().find(|action| action.id == id);
        if let Some(rest) = id.strip_prefix("builtin.") {
            if !valid_id(rest) {
                return Err(field_error(
                    "id",
                    "ids are lowercase letters, digits and dashes",
                ));
            }
            if target.is_none_or(|action| action.layer != Layer::BuiltIn) {
                return Err(field_error("id", "no built-in action has this id"));
            }
        } else if !valid_id(id) {
            return Err(field_error(
                "id",
                "ids are lowercase letters, digits and dashes",
            ));
        }
        if earlier.iter().any(|entry| entry.id == id) {
            return Err(field_error("id", "defined twice in this file"));
        }

        let mut entry = ActionEntry {
            id: id.to_owned(),
            line,
            ..ActionEntry::default()
        };
        for (key, item) in table.iter() {
            if !ACTION_KEYS.contains(&key) {
                return Err(field_error(key, "unknown field"));
            }
            let Some(value) = item.as_value() else {
                return Err(field_error(key, "expected a value, not a table"));
            };
            match key {
                "id" => {}
                "label" => {
                    entry.label =
                        Some(string(value).ok_or_else(|| field_error(key, "expected a string"))?)
                }
                "description" => {
                    entry.description =
                        Some(string(value).ok_or_else(|| field_error(key, "expected a string"))?)
                }
                "command" => {
                    entry.command =
                        Some(string(value).ok_or_else(|| field_error(key, "expected a string"))?)
                }
                "places" => {
                    let list = value
                        .as_array()
                        .ok_or_else(|| field_error(key, "expected a list of places"))?;
                    let mut places = Vec::new();
                    for place in list.iter() {
                        let name = place
                            .as_str()
                            .ok_or_else(|| field_error(key, "expected a list of places"))?;
                        let place = Place::from_name(name).ok_or_else(|| {
                            field_error(key, &format!("unknown place \"{name}\""))
                        })?;
                        places.push(place);
                    }
                    entry.places = Some(places);
                }
                "multi" => {
                    entry.multi = Some(
                        value
                            .as_bool()
                            .ok_or_else(|| field_error(key, "expected true or false"))?,
                    )
                }
                "enabled" => {
                    entry.enabled = Some(
                        value
                            .as_bool()
                            .ok_or_else(|| field_error(key, "expected true or false"))?,
                    )
                }
                "ai" => {
                    entry.ai = Some(
                        value
                            .as_bool()
                            .ok_or_else(|| field_error(key, "expected true or false"))?,
                    )
                }
                "confirm" => {
                    entry.confirm = Some(match value {
                        Value::Boolean(b) if *b.value() => Confirm::Yes,
                        Value::Boolean(_) => {
                            return Err(field_error(key, "expected true or a message"));
                        }
                        Value::String(s) => Confirm::Message(s.value().clone()),
                        _ => return Err(field_error(key, "expected true or a message")),
                    })
                }
                "icon" => {
                    let name = value
                        .as_str()
                        .ok_or_else(|| field_error(key, "expected an icon name"))?;
                    icons::check_icon(name).map_err(|message| field_error(key, &message))?;
                    entry.icon = Some(name.to_owned());
                }
                "layout" => {
                    entry.layout = Some(
                        value
                            .as_str()
                            .and_then(ActionLayout::from_name)
                            .ok_or_else(|| {
                                field_error(
                                    key,
                                    "expected \"icon-left\", \"icon-right\" or \"icon-only\"",
                                )
                            })?,
                    )
                }
                "shortcut" => {
                    let text = value
                        .as_str()
                        .ok_or_else(|| field_error(key, "expected a key combination"))?;
                    match shortcut::problem(text) {
                        None => entry.shortcut = Some(text.to_owned()),
                        Some(problem) => {
                            let warning = format!(
                                "{}:{}: action \"{id}\": shortcut: \"{text}\" is ignored: {problem}",
                                self.file,
                                self.line(table.key(key).and_then(|k| k.span())),
                            );
                            entry.shortcut_warning = Some(warning.clone());
                            warnings.push(warning);
                        }
                    }
                }
                "output" => {
                    entry.output = Some(match value.as_str() {
                        Some("log") => Output::Log,
                        Some("message") => Output::Message,
                        _ => return Err(field_error(key, "expected \"log\" or \"message\"")),
                    })
                }
                "timeout" => {
                    let seconds = value.as_integer().filter(|n| *n > 0).ok_or_else(|| {
                        field_error(key, "expected a whole number of seconds above 0")
                    })?;
                    entry.timeout = Some(seconds as u64);
                }
                "inputs" => entry.inputs = Some(self.inputs(value, id, &field_error)?),
                _ => unreachable!("every action key is matched"),
            }
        }

        if target.is_none() {
            for required in ["label", "command"] {
                if table.get(required).is_none() {
                    let span = header.clone();
                    return Err(self.error(
                        span,
                        format!("action \"{id}\": {required}: a new action needs a {required}"),
                    ));
                }
            }
        }

        // A hidden label needs an icon to show instead (spec §13.4).
        let layout = entry.layout.or(target.map(|a| a.layout));
        let has_icon = entry.icon.is_some() || target.is_some_and(|a| a.icon.is_some());
        if layout == Some(ActionLayout::IconOnly) && !has_icon {
            let field = if entry.layout.is_some() {
                "layout"
            } else {
                "icon"
            };
            return Err(field_error(field, "A hidden label needs an icon"));
        }

        // Unknown `${name}` in the effective command is a config error (§6.3).
        let command = entry
            .command
            .as_deref()
            .or(target.map(|a| a.command.as_str()));
        let inputs = entry
            .inputs
            .as_deref()
            .or(target.map(|a| a.inputs.as_slice()))
            .unwrap_or(&[]);
        if let Some(command) = command {
            for name in variables(command) {
                let known =
                    BUILT_IN_VARIABLES.contains(&name) || inputs.iter().any(|i| i.name == name);
                if !known {
                    let field = if entry.command.is_some() {
                        "command"
                    } else {
                        "inputs"
                    };
                    return Err(field_error(
                        field,
                        &format!("unknown variable \"${{{name}}}\""),
                    ));
                }
            }
        }
        Ok(entry)
    }

    fn inputs(
        &self,
        value: &Value,
        id: &str,
        field_error: &dyn Fn(&str, &str) -> ConfigError,
    ) -> Result<Vec<Input>> {
        let list = value
            .as_array()
            .ok_or_else(|| field_error("inputs", "expected a list of input tables"))?;
        let mut inputs: Vec<Input> = Vec::new();
        for item in list.iter() {
            let Some(table) = item.as_inline_table() else {
                return Err(field_error("inputs", "expected a list of input tables"));
            };
            let input = self.input(table, id, item.span())?;
            if inputs.iter().any(|other| other.name == input.name) {
                return Err(self.error(
                    item.span(),
                    format!(
                        "action \"{id}\": inputs: input \"{}\" is defined twice",
                        input.name
                    ),
                ));
            }
            inputs.push(input);
        }
        Ok(inputs)
    }

    fn input(&self, table: &InlineTable, id: &str, span: Option<Range<usize>>) -> Result<Input> {
        let error = |message: String| {
            self.error(span.clone(), format!("action \"{id}\": inputs: {message}"))
        };
        let name = table
            .get("name")
            .and_then(Value::as_str)
            .ok_or_else(|| error("each input needs a name".to_owned()))?;
        if !valid_input_name(name) {
            return Err(error(format!(
                "input \"{name}\": names are letters, digits, dashes and underscores"
            )));
        }
        if BUILT_IN_VARIABLES.contains(&name) {
            return Err(error(format!(
                "input \"{name}\": the name is a built-in variable"
            )));
        }
        let error = |message: &str| error(format!("input \"{name}\": {message}"));
        let kind_name = table.get("type").and_then(Value::as_str).ok_or_else(|| {
            error("type: expected \"text\", \"choice\", \"checkbox\" or \"branch\"")
        })?;
        let allowed: &[&str] = match kind_name {
            "text" | "branch" => &["name", "type", "title", "default"],
            "choice" => &["name", "type", "title", "default", "options"],
            "checkbox" => &["name", "type", "title", "default", "value"],
            other => return Err(error(&format!("type: unknown input type \"{other}\""))),
        };
        for (key, _) in table.iter() {
            if !allowed.contains(&key) {
                return Err(error(&format!("unknown field \"{key}\"")));
            }
        }
        let title = match table.get("title") {
            None => None,
            Some(v) => Some(
                v.as_str()
                    .ok_or_else(|| error("title: expected a string"))?
                    .to_owned(),
            ),
        };
        let string_default = || -> Result<Option<String>> {
            match table.get("default") {
                None => Ok(None),
                Some(v) => Ok(Some(
                    v.as_str()
                        .ok_or_else(|| error("default: expected a string"))?
                        .to_owned(),
                )),
            }
        };
        let kind = match kind_name {
            "text" => InputKind::Text {
                default: string_default()?,
            },
            "branch" => InputKind::Branch {
                default: string_default()?,
            },
            "choice" => {
                let options: Vec<String> = table
                    .get("options")
                    .and_then(Value::as_array)
                    .and_then(|list| list.iter().map(|v| v.as_str().map(str::to_owned)).collect())
                    .filter(|options: &Vec<String>| !options.is_empty())
                    .ok_or_else(|| error("options: a choice needs a list of options"))?;
                let default = string_default()?;
                if let Some(default) = &default
                    && !options.contains(default)
                {
                    return Err(error(&format!(
                        "default: \"{default}\" is not one of the options"
                    )));
                }
                InputKind::Choice { options, default }
            }
            "checkbox" => {
                let value = table
                    .get("value")
                    .and_then(Value::as_str)
                    .ok_or_else(|| {
                        error("value: a checkbox needs the value it substitutes when ticked")
                    })?
                    .to_owned();
                let default = match table.get("default") {
                    None => false,
                    Some(v) => v
                        .as_bool()
                        .ok_or_else(|| error("default: expected true or false"))?,
                };
                InputKind::Checkbox { value, default }
            }
            _ => unreachable!("input types are matched above"),
        };
        Ok(Input {
            name: name.to_owned(),
            title,
            kind,
        })
    }
}

fn string(value: &Value) -> Option<String> {
    value.as_str().map(str::to_owned)
}

/// `[a-z0-9][a-z0-9-]*` (spec §6.1).
pub(crate) fn valid_id(id: &str) -> bool {
    let mut chars = id.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn valid_input_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// The `${name}` tokens in a command, in order.
pub(crate) fn variables(command: &str) -> Vec<&str> {
    let mut names = Vec::new();
    let mut rest = command;
    while let Some(start) = rest.find("${") {
        let after = &rest[start + 2..];
        let Some(end) = after.find('}') else { break };
        names.push(&after[..end]);
        rest = &after[end + 1..];
    }
    names
}
