//! `[[action]]` entries inside a `toml_edit` document: finding one by id,
//! its text as a config change holds it, and comparing two entries for what
//! they set rather than how they are written.

use std::collections::BTreeMap;

use toml_edit::{ArrayOfTables, DocumentMut, Item, Table, Value};

use crate::error::ConfigError;

/// The `[[action]]` tables of a document, if it has any.
pub(crate) fn tables(document: &DocumentMut) -> Option<&ArrayOfTables> {
    document.get("action").and_then(Item::as_array_of_tables)
}

fn tables_mut(document: &mut DocumentMut) -> Option<&mut ArrayOfTables> {
    document
        .get_mut("action")
        .and_then(Item::as_array_of_tables_mut)
}

/// The id a table names, if it names one.
pub(crate) fn id_of(table: &Table) -> Option<&str> {
    table.get("id").and_then(Item::as_str)
}

/// The index of the entry whose id is `id`.
pub(crate) fn find(document: &DocumentMut, id: &str) -> Option<usize> {
    tables(document)?
        .iter()
        .position(|table| id_of(table) == Some(id))
}

pub(crate) fn get_mut(document: &mut DocumentMut, index: usize) -> &mut Table {
    tables_mut(document)
        .and_then(|tables| tables.get_mut(index))
        .expect("the index came from find")
}

/// Appends `table` at the end of the file, a blank line after what is there.
pub(crate) fn append(document: &mut DocumentMut, mut table: Table) {
    let empty = document.to_string().trim().is_empty();
    table.set_position(None);
    let prefix = table
        .decor()
        .prefix()
        .and_then(|prefix| prefix.as_str())
        .unwrap_or("")
        .trim_start_matches(['\n', '\r'])
        .to_owned();
    table
        .decor_mut()
        .set_prefix(if empty { prefix } else { format!("\n{prefix}") });
    document
        .entry("action")
        .or_insert_with(|| Item::ArrayOfTables(ArrayOfTables::new()))
        .as_array_of_tables_mut()
        .expect("the file loaded, so `action` is a list of tables")
        .push(table);
}

/// Puts `table` in place of the entry at `index`, keeping its spacing.
pub(crate) fn replace(document: &mut DocumentMut, index: usize, mut table: Table) {
    let old = get_mut(document, index);
    table.set_position(old.position());
    *table.decor_mut() = old.decor().clone();
    *old = table;
}

/// Removes the entry at `index`, and the `action` key once no entry is left.
pub(crate) fn remove(document: &mut DocumentMut, index: usize) {
    if let Some(tables) = tables_mut(document) {
        tables.remove(index);
        if tables.is_empty() {
            document.remove("action");
        }
    }
}

/// The entry whose id is `id` as one `[[action]]` block; empty when absent.
pub(crate) fn text_of(document: &DocumentMut, id: &str) -> String {
    find(document, id)
        .and_then(|index| tables(document)?.get(index))
        .map(block)
        .unwrap_or_default()
}

/// One table as a `[[action]]` block of its own, comments kept, without
/// the blank lines that separated it from the entry above.
pub(crate) fn block(table: &Table) -> String {
    let mut table = table.clone();
    table.set_position(None);
    let prefix = table
        .decor()
        .prefix()
        .and_then(|prefix| prefix.as_str())
        .unwrap_or("")
        .trim_start_matches(['\n', '\r'])
        .to_owned();
    table.decor_mut().set_prefix(prefix);
    let mut tables = ArrayOfTables::new();
    tables.push(table);
    let mut document = DocumentMut::new();
    document.insert("action", Item::ArrayOfTables(tables));
    document.to_string()
}

/// Reads `text` as exactly one `[[action]]` block and nothing else.
pub(crate) fn parse_block(text: &str) -> Result<Table, String> {
    let document: DocumentMut = text.parse().map_err(|error: toml_edit::TomlError| {
        let offset = error.span().map_or(0, |span| span.start);
        ConfigError::parse("<input>", text, offset, error.message()).to_string()
    })?;
    let only_actions = document.iter().all(|(key, _)| key == "action");
    match tables(&document) {
        Some(tables) if only_actions && tables.len() == 1 => {
            Ok(tables.get(0).expect("one table").clone())
        }
        _ => Err("expected exactly one [[action]] block and nothing else".to_owned()),
    }
}

/// Reads `text` as the value of one field, as TOML writes it (`"Ship"`,
/// `["toolbar"]`, `true`, `5`).
pub(crate) fn parse_value(field: &str, text: &str) -> Result<Value, String> {
    let document: DocumentMut =
        format!("value = {text}\n")
            .parse()
            .map_err(|error: toml_edit::TomlError| {
                format!(
                    "{field}: not a TOML value: {text} ({})",
                    error.message().trim()
                )
            })?;
    match document.get("value") {
        Some(Item::Value(value)) if document.len() == 1 => {
            let mut value = value.clone();
            value.decor_mut().set_prefix(" ");
            value.decor_mut().set_suffix("");
            Ok(value)
        }
        _ => Err(format!("{field}: not a TOML value: {text}")),
    }
}

/// Whether two `[[action]]` blocks set the same fields to the same values,
/// whatever their comments, spacing, quoting or key order. Empty is absent.
pub(crate) fn same(left: &str, right: &str) -> bool {
    canonical(left) == canonical(right)
}

fn canonical(text: &str) -> Option<String> {
    if text.trim().is_empty() {
        return None;
    }
    let document: DocumentMut = text.parse().ok()?;
    let table = tables(&document)?.get(0)?;
    Some(table_text(table))
}

fn table_text(table: &Table) -> String {
    let fields: BTreeMap<&str, String> = table
        .iter()
        .map(|(key, item)| {
            let value = match item {
                Item::Value(value) => value_text(value),
                Item::Table(table) => table_text(table),
                other => other.to_string(),
            };
            (key, value)
        })
        .collect();
    format!("{fields:?}")
}

fn value_text(value: &Value) -> String {
    match value {
        Value::String(text) => format!("{:?}", text.value()),
        Value::Integer(number) => number.value().to_string(),
        Value::Float(number) => number.value().to_string(),
        Value::Boolean(flag) => flag.value().to_string(),
        Value::Datetime(time) => time.value().to_string(),
        Value::Array(items) => {
            let items: Vec<String> = items.iter().map(value_text).collect();
            format!("[{}]", items.join(","))
        }
        Value::InlineTable(table) => {
            let fields: BTreeMap<&str, String> = table
                .iter()
                .map(|(key, value)| (key, value_text(value)))
                .collect();
            format!("{fields:?}")
        }
    }
}
