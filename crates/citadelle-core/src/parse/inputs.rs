//! Reading an action's `inputs` list (spec §6.4).

use std::ops::Range;

use toml_edit::{InlineTable, Value};

use super::{BUILT_IN_VARIABLES, Parser, Result};
use crate::error::ConfigError;
use crate::model::{Input, InputKind};

impl Parser<'_> {
    pub(super) fn inputs(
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

fn valid_input_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}
