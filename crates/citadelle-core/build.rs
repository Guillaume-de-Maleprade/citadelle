//! Compiles the vendored Lucide set's names and aliases into the crate (spec
//! §13.4, ADR 0004, ADR 0005), so they need no hand-synced name list. The
//! SVG bodies stay out of the binary; only the client draws them.

use std::collections::{BTreeMap, BTreeSet};
use std::env;
use std::fmt::Write;
use std::fs;
use std::path::Path;

use serde_json::Value;

/// The vendored Lucide set, in Iconify JSON.
const FILE: &str = "../../assets/icon-packs/lucide.json";

fn main() {
    println!("cargo::rerun-if-changed={FILE}");
    let text = fs::read_to_string(FILE).unwrap_or_else(|error| panic!("{FILE}: {error}"));
    let lucide: Value =
        serde_json::from_str(&text).unwrap_or_else(|error| panic!("{FILE}: {error}"));
    let version = lucide["info"]["version"]
        .as_str()
        .unwrap_or_else(|| panic!("{FILE}: no info.version"));
    let names: BTreeSet<&str> = lucide["icons"]
        .as_object()
        .unwrap_or_else(|| panic!("{FILE}: no icons"))
        .keys()
        .map(String::as_str)
        .collect();
    let aliases: BTreeMap<&str, &str> = lucide["aliases"]
        .as_object()
        .map(|aliases| {
            aliases
                .iter()
                .map(|(alias, target)| {
                    let parent = target["parent"]
                        .as_str()
                        .unwrap_or_else(|| panic!("{FILE}: alias {alias} has no parent"));
                    assert!(names.contains(parent), "{FILE}: alias {alias} -> {parent}");
                    (alias.as_str(), parent)
                })
                .collect()
        })
        .unwrap_or_default();
    let mut out = format!("Lucide {{\n    version: {version:?},\n    names: &[");
    for icon in &names {
        write!(out, "{icon:?},").unwrap();
    }
    out.push_str("],\n    aliases: &[");
    for (alias, parent) in &aliases {
        write!(out, "({alias:?}, {parent:?}),").unwrap();
    }
    out.push_str("],\n}");
    let dest = Path::new(&env::var("OUT_DIR").unwrap()).join("lucide.rs");
    fs::write(dest, out).unwrap();
}
