/** The `[settings]` the backend sends with every config view (spec §27). */

import { DEFAULT_THEME, type Theme } from '../theme';

export type { Theme };

/** The effective `[settings]` (Rust: `citadelle_core::Settings`). */
export interface Settings {
  theme: Theme;
  aiActions: boolean;
  timeFormat: TimeFormat;
  /** The commit graph in the history list. */
  graph: boolean;
  graphWidth: GraphWidth;
  /** Which parts of the graph glow (#135). */
  graphGlow: GraphGlow;
  /** Merges collapsed in the history list, with the graph on. */
  collapseMerges: boolean;
  /** Each repo remembers whether its branch tree is shown; off: one window-wide state. */
  branchTreePerRepo: boolean;
}

/**
 * The settings until the config first loads; every loaded view carries its
 * own, defaults filled in. Twin of `Settings::default()` in
 * `crates/citadelle-core/src/model.rs`: change both together.
 */
export const DEFAULT_SETTINGS: Readonly<Settings> = {
  theme: DEFAULT_THEME,
  aiActions: false,
  timeFormat: 'system',
  graph: true,
  graphWidth: 'per-row',
  graphGlow: 'selected',
  collapseMerges: true,
  branchTreePerRepo: false,
};

/** How wide the graph column is (Rust: `citadelle_core::GraphWidth`). */
export type GraphWidth = 'per-row' | 'fixed';

/** Which parts of the graph glow (Rust: `citadelle_core::GraphGlow`). */
export type GraphGlow = 'off' | 'all' | 'selected' | 'hover';

/** How history dates show the time of day (Rust: `citadelle_core::TimeFormat`). */
export type TimeFormat = 'system' | '24h' | '12h';
