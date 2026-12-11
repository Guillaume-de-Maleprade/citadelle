/** The window layout the backend keeps in app state (spec §12). */

/** How the diffs show a file's changes (see `GLOSSARY.md`; Rust: `citadelle_core::DiffView`). */
export type DiffView = 'unified' | 'split';

/** A column of the table history style (#230), in its fixed order. */
export type ColumnName = 'graph' | 'description' | 'author' | 'date' | 'commit';

/** The window layout kept in app state (spec §12; Rust: `citadelle_core::Layout`). */
export interface Layout {
  /** Divider positions by name, each the share before the divider (0 to 1). */
  dividers: Record<string, number>;
  diffView: DiffView;
  /** Long diff lines wrap instead of scrolling sideways. */
  wrapLines: boolean;
  /** The table history style's column widths in px, by column (#230); a missing one is at its default. */
  historyColumns: Partial<Record<ColumnName, number>>;
}

/** The layout until app state is read, or when it can't be. */
export const DEFAULT_LAYOUT: Readonly<Layout> = {
  dividers: {},
  diffView: 'split',
  wrapLines: false,
  historyColumns: {},
};
