//! Searching icon names (spec §13.4): `citadelle icons` and MCP
//! `list_icons` (spec §30, §31.1).

use citadelle_core::list_icons;

#[test]
fn finds_pack_icons_by_name_with_the_exact_match_first() {
    let found = list_icons(Some("lucide"), "fork").unwrap();
    assert!(found.contains(&"git-fork"), "{found:?}");
    assert_eq!(
        list_icons(Some("lucide"), "git-fork").unwrap()[0],
        "git-fork"
    );
}

#[test]
fn finds_a_pack_icon_by_its_alias_but_lists_its_current_name() {
    let found = list_icons(Some("lucide"), "alarm-check").unwrap();
    assert!(found.contains(&"alarm-clock-check"), "{found:?}");
    assert!(!found.contains(&"alarm-check"), "{found:?}");
}

#[test]
fn without_a_pack_searches_the_clients_own_icons() {
    assert_eq!(
        list_icons(None, " Che ").unwrap(),
        ["chevron", "check", "checkout", "cherry-pick"]
    );
    assert_eq!(list_icons(None, "").unwrap().len(), 37);
}

#[test]
fn an_unknown_pack_is_refused_naming_the_packs() {
    assert_eq!(
        list_icons(Some("material"), "home").unwrap_err(),
        "unknown icon pack \"material\"; packs: lucide"
    );
}
