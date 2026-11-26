//! `citadelle schema` (spec §30): the core schema, as text or JSON.

use citadelle_core::Schema;

pub fn human(schema: &Schema) -> String {
    let vars = |names: &[&str]| {
        names
            .iter()
            .map(|name| format!("${{{name}}}"))
            .collect::<Vec<_>>()
            .join(", ")
    };
    let mut out = String::new();
    out.push_str(&format!(
        "Variables everywhere: {}\n",
        vars(&schema.everywhere)
    ));
    out.push_str("\nPlaces:\n");
    for place in &schema.places {
        out.push_str(&format!("  {}: {}\n", place.name, place.shows));
        if !place.variables.is_empty() {
            out.push_str(&format!("    variables: {}\n", vars(&place.variables)));
        }
        if !place.notes.is_empty() {
            out.push_str(&format!("    {}\n", place.notes));
        }
    }
    out.push_str("\nInput types:\n");
    for input in &schema.input_types {
        out.push_str(&format!(
            "  {}: {}; value: {}\n    keys: {}\n",
            input.name,
            input.control,
            input.value,
            input.keys.join(", ")
        ));
    }
    out.push_str("\nAction fields:\n");
    for field in &schema.fields {
        let required = match field.required {
            "no" => String::new(),
            other => format!(", required: {other}"),
        };
        out.push_str(&format!(
            "  {} ({}{required}): {}\n",
            field.name, field.kind, field.meaning
        ));
    }
    out.push_str("\nRules:\n");
    for rule in &schema.rules {
        out.push_str(&format!("  - {rule}\n"));
    }
    out.push_str(&format!(
        "\nIcons: Lucide {} ({} icons); search them with `citadelle icons <search>`\n",
        schema.lucide.version, schema.lucide.count
    ));
    out
}
