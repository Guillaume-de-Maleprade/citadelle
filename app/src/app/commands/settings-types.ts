/** The `[settings]` the backend sends with every config view (spec §27). */

/** `[settings] theme`: the OS choice, or a forced light or dark (Rust: `citadelle_core::Theme`). */
export type Theme = 'system' | 'light' | 'dark';

/** What the document shows: `system` resolved to the OS choice. */
export type ResolvedTheme = 'dark' | 'light';

/**
 * The app default (spec §13.5), until `ConfigStore` reads `[settings] theme`.
 * Twin of `Theme::default()` in `crates/citadelle-core/src/settings.rs`.
 */
export const DEFAULT_THEME: Theme = 'system';

/** The effective `[settings]` (Rust: `citadelle_core::Settings`). */
export interface Settings {
  theme: Theme;
  aiActions: boolean;
  timeFormat: TimeFormat;
  /** Stacked or table rows in the history list (#230). */
  historyStyle: HistoryStyle;
  /** The commit graph in the history list. */
  graph: boolean;
  graphWidth: GraphWidth;
  /** Which parts of the graph glow (#135). */
  graphGlow: GraphGlow;
  /** Merges collapsed in the history list, with the graph on. */
  collapseMerges: boolean;
  /** Each repo remembers whether its branch tree is shown; off: one window-wide state. */
  branchTreePerRepo: boolean;
  /** A worktree's tab joins a group with its repo's other tab (#173). */
  groupWorktreeTabs: boolean;
}

/**
 * The settings until the config first loads; every loaded view carries its
 * own, defaults filled in. Twin of `Settings::default()` in
 * `crates/citadelle-core/src/settings.rs`: change both together.
 */
export const DEFAULT_SETTINGS: Readonly<Settings> = {
  theme: DEFAULT_THEME,
  aiActions: false,
  timeFormat: 'system',
  historyStyle: 'stacked',
  graph: true,
  graphWidth: 'per-row',
  graphGlow: 'selected',
  collapseMerges: true,
  branchTreePerRepo: false,
  groupWorktreeTabs: true,
};

/** How the history list shows a commit (Rust: `citadelle_core::HistoryStyle`). */
export type HistoryStyle = 'stacked' | 'table';

/** How wide the graph column is (Rust: `citadelle_core::GraphWidth`). */
export type GraphWidth = 'per-row' | 'fixed';

/** Which parts of the graph glow (Rust: `citadelle_core::GraphGlow`). */
export type GraphGlow = 'off' | 'all' | 'selected' | 'hover';

/** How history dates show the time of day (Rust: `citadelle_core::TimeFormat`). */
export type TimeFormat = 'system' | '24h' | '12h';
