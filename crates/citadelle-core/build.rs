//! Compiles the vendored icon packs' names and aliases into the crate (spec
//! §13.4, ADR 0004), so the packs need no hand-synced name list. The SVG
//! bodies stay out of the binary; only the client draws them.

use std::collections::{BTreeMap, BTreeSet};
use std::env;
use std::fmt::Write;
use std::fs;
use std::path::Path;

use serde_json::Value;

/// Each pack the client ships: its name and its Iconify JSON file.
const PACKS: &[(&str, &str)] = &[("lucide", "../../assets/icon-packs/lucide.json")];

fn main() {
    let mut out = String::from("&[\n");
    for (name, file) in PACKS {
        println!("cargo::rerun-if-changed={file}");
        let text = fs::read_to_string(file).unwrap_or_else(|error| panic!("{file}: {error}"));
        let pack: Value =
            serde_json::from_str(&text).unwrap_or_else(|error| panic!("{file}: {error}"));
        let version = pack["info"]["version"]
            .as_str()
            .unwrap_or_else(|| panic!("{file}: no info.version"));
        let names: BTreeSet<&str> = pack["icons"]
            .as_object()
            .unwrap_or_else(|| panic!("{file}: no icons"))
            .keys()
            .map(String::as_str)
            .collect();
        let aliases: BTreeMap<&str, &str> = pack["aliases"]
            .as_object()
            .map(|aliases| {
                aliases
                    .iter()
                    .map(|(alias, target)| {
                        let parent = target["parent"]
                            .as_str()
                            .unwrap_or_else(|| panic!("{file}: alias {alias} has no parent"));
                        assert!(names.contains(parent), "{file}: alias {alias} -> {parent}");
                        (alias.as_str(), parent)
                    })
                    .collect()
            })
            .unwrap_or_default();
        writeln!(
            out,
            "    IconPack {{\n        name: {name:?},\n        version: {version:?},"
        )
        .unwrap();
        out.push_str("        names: &[");
        for icon in &names {
            write!(out, "{icon:?},").unwrap();
        }
        out.push_str("],\n        aliases: &[");
        for (alias, parent) in &aliases {
            write!(out, "({alias:?}, {parent:?}),").unwrap();
        }
        out.push_str("],\n    },\n");
    }
    out.push(']');
    let dest = Path::new(&env::var("OUT_DIR").unwrap()).join("icon_packs.rs");
    fs::write(dest, out).unwrap();
}
