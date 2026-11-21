import { DiffLine, FileDiff } from '../commands/commands';

/**
 * One row of a split hunk (spec §15): indexes into the hunk's lines, the old
 * side on the left and the new side on the right. A context line sits on
 * both sides; `null` is a blank filler.
 */
export interface SplitRow {
  left: number | null;
  right: number | null;
}

/** The row's line on one side: left holds removed lines, right added ones. */
export function rowLine(row: SplitRow, side: 'removed' | 'added'): number | null {
  return side === 'removed' ? row.left : row.right;
}

/**
 * The rows of a hunk in the split Diff view: each run of changed lines pairs
 * its removed and added lines row by row, the shorter side padded with
 * fillers.
 */
export function splitRows(lines: readonly DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let removed: number[] = [];
  let added: number[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      rows.push({ left: removed[i] ?? null, right: added[i] ?? null });
    }
    removed = [];
    added = [];
  };
  lines.forEach((line, index) => {
    if (line.kind === 'removed') removed.push(index);
    else if (line.kind === 'added') added.push(index);
    else {
      flush();
      rows.push({ left: index, right: index });
    }
  });
  flush();
  return rows;
}

/** Added, deleted and untracked files have one side only: they stay unified. */
export function showsSplit(file: FileDiff, untracked: boolean): boolean {
  return !untracked && file.status !== 'A' && file.status !== 'D';
}
