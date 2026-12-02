//! The config schema `citadelle schema` and MCP `describe_schema` print
//! (spec §6, §30, §31.1).

use citadelle_core::{Layer, parse_layer, schema};

fn place<'a>(schema: &'a citadelle_core::Schema, name: &str) -> &'a citadelle_core::PlaceSchema {
    schema
        .places
        .iter()
        .find(|place| place.name == name)
        .unwrap_or_else(|| panic!("no place {name}"))
}

#[test]
fn lists_every_place_in_spec_order() {
    let names: Vec<_> = schema().places.iter().map(|place| place.name).collect();
    assert_eq!(
        names,
        [
            "toolbar",
            "palette",
            "commit",
            "working",
            "file",
            "branch",
            "commit-box"
        ]
    );
}

#[test]
fn gives_each_place_its_extra_variables() {
    let schema = schema();
    assert_eq!(schema.everywhere, ["repo", "head"]);
    assert_eq!(place(&schema, "commit").variables, ["sha", "shas"]);
    assert_eq!(place(&schema, "file").variables, ["file", "files", "sha"]);
    assert_eq!(place(&schema, "branch").variables, ["branch"]);
    assert!(place(&schema, "working").variables.is_empty());
    assert!(place(&schema, "commit-box").variables.is_empty());
}

#[test]
fn every_place_the_schema_names_is_accepted_by_the_parser() {
    for place in schema().places {
        let text = format!(
            "[[action]]\nid = \"a\"\nlabel = \"A\"\ncommand = \"true\"\nplaces = [\"{}\"]\n",
            place.name
        );
        parse_layer("config.toml", &text, Layer::User, &[])
            .unwrap_or_else(|error| panic!("{}: {error}", place.name));
    }
}

#[test]
fn lists_the_four_input_types_with_their_keys() {
    let schema = schema();
    let types: Vec<_> = schema.input_types.iter().map(|t| t.name).collect();
    assert_eq!(types, ["text", "choice", "checkbox", "branch"]);
    let choice = &schema.input_types[1];
    assert!(choice.keys.contains(&"options"));
}

#[test]
fn lists_every_action_field_the_parser_accepts_and_marks_the_required_ones() {
    let schema = schema();
    let fields: Vec<_> = schema.fields.iter().map(|field| field.name).collect();
    assert_eq!(
        fields,
        [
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
            "detach"
        ]
    );
    let required: Vec<_> = schema
        .fields
        .iter()
        .filter(|field| field.required != "no")
        .map(|field| field.name)
        .collect();
    assert_eq!(required, ["id", "label", "command"]);
}

#[test]
fn the_picks_and_an_alias_are_accepted_by_the_parser() {
    for icon in [
        "play",
        "refresh-cw",
        "git-commit-vertical",
        "cherry",
        "alarm-check",
    ] {
        let text = format!(
            "[[action]]\nid = \"a\"\nlabel = \"A\"\ncommand = \"true\"\nicon = \"{icon}\"\n"
        );
        parse_layer("config.toml", &text, Layer::User, &[])
            .unwrap_or_else(|error| panic!("{icon}: {error}"));
    }
}

#[test]
fn describes_the_three_layouts() {
    let schema = schema();
    let layout = schema.fields.iter().find(|f| f.name == "layout").unwrap();
    for name in ["icon-left", "icon-right", "icon-only"] {
        assert!(layout.kind.contains(name), "{}", layout.kind);
    }
}

#[test]
fn serializes_to_json_for_scripts_and_the_mcp_server() {
    let json = serde_json::to_value(schema()).unwrap();
    assert_eq!(json["places"][0]["name"], "toolbar");
    assert_eq!(json["inputTypes"][2]["name"], "checkbox");
}

#[test]
fn reports_the_lucide_version_and_icon_count_not_its_names() {
    let lucide = schema().lucide;
    assert!(lucide.version.split('.').count() == 3, "{}", lucide.version);
    assert!(lucide.count > 1000, "{}", lucide.count);
}
