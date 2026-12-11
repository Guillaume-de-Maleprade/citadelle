//! The `[settings]` table of the user file (spec §5.1, §5.5).

use citadelle_core::{ConfigSet, GraphGlow, GraphWidth, HistoryStyle, Settings, Theme, TimeFormat};

const USER: &str = "C:/Users/me/AppData/Roaming/Citadelle/config.toml";

#[test]
fn reads_settings_from_the_user_file() {
    let mut set = ConfigSet::with_builtins(Vec::new());
    set.load_user(
        USER,
        Some(
            "[settings]\ntheme = \"light\"\nai_actions = true\ntime_format = \"12h\"\n\
             history_style = \"table\"\ngraph = false\ngraph_width = \"fixed\"\ngraph_glow = \"hover\"\ncollapse_merges = false\n\
             branch_tree_per_repo = true\ngroup_worktree_tabs = false\n",
        ),
    )
    .unwrap();

    assert_eq!(
        set.settings(),
        Settings {
            theme: Theme::Light,
            ai_actions: true,
            time_format: TimeFormat::H12,
            history_style: HistoryStyle::Table,
            graph: false,
            graph_width: GraphWidth::Fixed,
            graph_glow: GraphGlow::Hover,
            collapse_merges: false,
            branch_tree_per_repo: true,
            group_worktree_tabs: false,
        }
    );
}

#[test]
fn refuses_an_unknown_time_format() {
    let mut set = ConfigSet::with_builtins(Vec::new());
    let error = set
        .load_user(USER, Some("[settings]\ntime_format = \"am-pm\"\n"))
        .unwrap_err();

    assert!(
        error
            .to_string()
            .contains("expected \"system\", \"24h\" or \"12h\""),
        "{error}"
    );
}

#[test]
fn refuses_an_unknown_graph_width_or_a_graph_that_is_not_a_switch() {
    let mut set = ConfigSet::with_builtins(Vec::new());
    let width = set
        .load_user(
            USER,
            Some(
                "[settings]
graph_width = \"wide\"
",
            ),
        )
        .unwrap_err();
    let graph = set
        .load_user(
            USER,
            Some(
                "[settings]
graph = \"yes\"
",
            ),
        )
        .unwrap_err();

    assert!(
        width
            .to_string()
            .contains("graph_width: unknown \"wide\", expected \"per-row\" or \"fixed\""),
        "{width}"
    );
    assert!(
        graph.to_string().contains("graph: expected true or false"),
        "{graph}"
    );
}

#[test]
fn refuses_a_collapse_merges_that_is_not_a_switch() {
    let mut set = ConfigSet::with_builtins(Vec::new());
    let error = set
        .load_user(USER, Some("[settings]\ncollapse_merges = 1\n"))
        .unwrap_err();

    assert!(
        error
            .to_string()
            .contains("collapse_merges: expected true or false"),
        "{error}"
    );
}

#[test]
fn glows_the_selected_lane_by_default_and_refuses_an_unknown_glow() {
    assert_eq!(Settings::default().graph_glow, GraphGlow::Selected);
    let mut set = ConfigSet::with_builtins(Vec::new());
    let error = set
        .load_user(USER, Some("[settings]\ngraph_glow = \"pulse\"\n"))
        .unwrap_err();

    assert!(error.to_string().contains("graph_glow"), "{error}");
}

#[test]
fn reads_each_theme() {
    for (text, theme) in [
        ("system", Theme::System),
        ("light", Theme::Light),
        ("dark", Theme::Dark),
    ] {
        let mut set = ConfigSet::with_builtins(Vec::new());
        set.load_user(USER, Some(&format!("[settings]\ntheme = \"{text}\"\n")))
            .unwrap();
        assert_eq!(set.settings().theme, theme);
    }
}

#[test]
fn refuses_an_unknown_history_style() {
    let mut set = ConfigSet::with_builtins(Vec::new());
    let error = set
        .load_user(USER, Some("[settings]\nhistory_style = \"grid\"\n"))
        .unwrap_err();

    assert!(
        error
            .to_string()
            .contains("history_style: unknown \"grid\", expected \"stacked\" or \"table\""),
        "{error}"
    );
}
