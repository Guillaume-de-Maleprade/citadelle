import { Commit } from '../commands/commands';

/**
 * A history row: the index of a loaded commit (0 is the newest), or
 * `WORKING_DIR` for the working-directory row pinned above them.
 */
export type Row = number;
export const WORKING_DIR: Row = -1;

/**
 * What is selected in the history list (spec §14). Immutable: every gesture
 * returns a new value. Either the working-directory row alone, or one or more
 * commits; the working-directory row is never part of a multi-selection.
 */
export interface HistorySelection {
  /** Where a Shift range starts: the last row clicked or Ctrl+clicked. */
  readonly anchor: Row;
  /** The row the keys move from, kept in view. */
  readonly cursor: Row;
  readonly rows: ReadonlySet<Row>;
}

/** Click: select this one row. */
export function click(row: Row): HistorySelection {
  return { anchor: row, cursor: row, rows: new Set([row]) };
}

/** Ctrl+click: toggle a commit in or out, never leaving nothing selected. */
export function toggle(selection: HistorySelection, row: Row): HistorySelection {
  if (row === WORKING_DIR || selection.rows.has(WORKING_DIR)) return click(row);
  const rows = new Set(selection.rows);
  if (rows.has(row)) rows.delete(row);
  else rows.add(row);
  if (rows.size === 0) return selection;
  return { anchor: row, cursor: row, rows };
}

/** Shift+click: select the range from the anchor to this row. */
export function extendTo(selection: HistorySelection, row: Row): HistorySelection {
  if (row === WORKING_DIR || selection.anchor === WORKING_DIR) return click(row);
  return { anchor: selection.anchor, cursor: row, rows: range(selection.anchor, row) };
}

/**
 * Right-click, before a row's context menu opens: a row already selected
 * keeps the selection (the menu acts on all of it); any other row is
 * selected alone.
 */
export function rightClick(selection: HistorySelection, row: Row): HistorySelection {
  return selection.rows.has(row) ? selection : click(row);
}

/** ↑/↓: move one row and select it alone. */
export function moveBy(
  selection: HistorySelection,
  delta: number,
  count: number,
): HistorySelection {
  return click(clamp(selection.cursor + delta, WORKING_DIR, count - 1));
}

/** Shift+↑/↓: move the cursor and select the range from the anchor, commits only. */
export function extendBy(
  selection: HistorySelection,
  delta: number,
  count: number,
): HistorySelection {
  if (count === 0) return selection;
  if (selection.anchor === WORKING_DIR) return delta > 0 ? click(0) : selection;
  return extendTo(selection, clamp(selection.cursor + delta, 0, count - 1));
}

/** Home/End: the newest or the oldest loaded commit. */
export function jumpTo(end: 'newest' | 'oldest', count: number): HistorySelection {
  if (count === 0) return click(WORKING_DIR);
  return click(end === 'newest' ? 0 : count - 1);
}

export function isSelected(selection: HistorySelection, row: Row): boolean {
  return selection.rows.has(row);
}

/** The selected commits' SHAs, oldest first, as `${shas}` takes them. */
export function selectedShas(selection: HistorySelection, commits: readonly Commit[]): string[] {
  return [...selection.rows]
    .filter((row) => row !== WORKING_DIR && row < commits.length)
    .sort((a, b) => b - a)
    .map((row) => commits[row].sha);
}

/**
 * The same selection after the commits were read again (spec §23.4): each
 * selected commit followed by SHA to its new row. When none survives (amend,
 * rebase, reset), the working-directory row.
 */
export function keepBySha(
  selection: HistorySelection,
  before: readonly Commit[],
  after: readonly Commit[],
): HistorySelection {
  if (selection.rows.has(WORKING_DIR)) return selection;
  const rows = new Map(after.map((commit, row) => [commit.sha, row]));
  const follow = (row: Row) => rows.get(before[row]?.sha ?? '') ?? null;
  const kept = [...selection.rows]
    .map(follow)
    .filter((row): row is Row => row !== null)
    .sort((a, b) => a - b);
  if (kept.length === 0) return click(WORKING_DIR);
  return {
    anchor: follow(selection.anchor) ?? kept[0],
    cursor: follow(selection.cursor) ?? kept[0],
    rows: new Set(kept),
  };
}

function range(from: Row, to: Row): Set<Row> {
  const rows = new Set<Row>();
  for (let row = Math.min(from, to); row <= Math.max(from, to); row++) rows.add(row);
  return rows;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Whether two selections hold the same rows, anchor and cursor. */
export function sameRows(a: HistorySelection, b: HistorySelection): boolean {
  return (
    a.anchor === b.anchor &&
    a.cursor === b.cursor &&
    a.rows.size === b.rows.size &&
    [...a.rows].every((row) => b.rows.has(row))
  );
}
