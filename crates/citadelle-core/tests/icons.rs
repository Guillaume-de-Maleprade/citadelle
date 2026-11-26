//! Searching icon names (spec §13.4): `citadelle icons` and MCP
//! `list_icons` (spec §30, §31.1).

use citadelle_core::list_icons;

#[test]
fn finds_lucide_icons_by_name_with_the_exact_match_first() {
    let found = list_icons("fork");
    assert!(found.contains(&"git-fork"), "{found:?}");
    assert_eq!(list_icons(" Git-Fork ")[0], "git-fork");
}

#[test]
fn finds_an_icon_by_its_alias_but_lists_its_current_name() {
    let found = list_icons("alarm-check");
    assert!(found.contains(&"alarm-clock-check"), "{found:?}");
    assert!(!found.contains(&"alarm-check"), "{found:?}");
}

#[test]
fn an_empty_search_lists_every_icon() {
    assert!(list_icons("").len() > 1000);
    assert!(list_icons("").contains(&"play"));
}
