import { DiffLine, FileDiff, HunkPick, Zone } from '../commands/commands';
import { rowLine, splitRows } from '../diff/split-rows';

/** A line of a file's diff: its hunk and its index in that hunk. */
export interface LinePoint {
  hunk: number;
  line: number;
}

/**
 * A gutter of the split Diff view (spec §15): the left one picks removed
 * lines, the right one added lines.
 */
export type LineSide = 'removed' | 'added';

/**
 * Lines picked in the gutter (spec §16.2): inside one file of one zone, maybe
 * across hunks. Immutable: every gesture returns a new value.
 */
export interface LineSelection {
  zone: Zone;
  path: string;
  /** Where a Shift-click or a drag range starts. */
  anchor: LinePoint;
  /**
   * Set when the last gesture was in a split gutter: the anchor's side, the
   * only side a range then picks. `null` in the unified view.
   */
  side: LineSide | null;
  /** The picked lines, as `lineKey` values. */
  lines: ReadonlySet<string>;
}

export function lineKey({ hunk, line }: LinePoint): string {
  return `${hunk}:${line}`;
}

/** Only added and removed lines can be picked: context moves with them. */
function isChange(file: FileDiff, at: LinePoint): boolean {
  const kind = kindOf(file, at);
  return kind === 'added' || kind === 'removed';
}

/**
 * Click (or the start of a drag): this one line. A context line picks
 * nothing, and neither does a split gutter on the other side of the line.
 */
export function pickLine(
  zone: Zone,
  file: FileDiff,
  at: LinePoint,
  side: LineSide | null = null,
): LineSelection | null {
  if (!isChange(file, at) || (side !== null && kindOf(file, at) !== side)) return null;
  return { zone, path: file.path, anchor: at, side, lines: new Set([lineKey(at)]) };
}

/**
 * Shift-click, drag or Shift+arrow: every changed line from the anchor to
 * `to`, in file order, across hunks. A selection in another file or zone
 * starts over. `side` is the split gutter of the gesture, `null` for the
 * unified view or the keyboard: in split the range stays on the anchor's
 * side and runs over rows, so `to` may be any line of a row.
 */
export function extendLines(
  selection: LineSelection | null,
  zone: Zone,
  file: FileDiff,
  to: LinePoint,
  side: LineSide | null = null,
): LineSelection | null {
  if (!selection || selection.zone !== zone || selection.path !== file.path) {
    return pickLine(zone, file, to, side);
  }
  if (side !== null) {
    const anchorSide = kindOf(file, selection.anchor) as LineSide;
    return {
      ...selection,
      side: anchorSide,
      lines: sideRange(file, selection.anchor, anchorSide, to),
    };
  }
  const [from, until] =
    compare(selection.anchor, to) <= 0 ? [selection.anchor, to] : [to, selection.anchor];
  const lines = new Set<string>();
  file.hunks.forEach((hunk, h) =>
    hunk.lines.forEach((_, l) => {
      const point = { hunk: h, line: l };
      if (compare(from, point) <= 0 && compare(point, until) <= 0 && isChange(file, point)) {
        lines.add(lineKey(point));
      }
    }),
  );
  return { ...selection, side: null, lines };
}

function kindOf(file: FileDiff, { hunk, line }: LinePoint): DiffLine['kind'] | undefined {
  return file.hunks[hunk]?.lines[line]?.kind;
}

function compare(a: LinePoint, b: LinePoint): number {
  return a.hunk - b.hunk || a.line - b.line;
}

/** `side`'s changed lines in the split rows from the anchor's row to `to`'s. */
function sideRange(file: FileDiff, anchor: LinePoint, side: LineSide, to: LinePoint): Set<string> {
  const rows = file.hunks.map((hunk) => splitRows(hunk.lines));
  const rowOf = ({ hunk, line }: LinePoint): LinePoint => ({
    hunk,
    line: rows[hunk]?.findIndex((row) => row.left === line || row.right === line) ?? -1,
  });
  const [from, until] = [rowOf(anchor), rowOf(to)].sort(compare);
  const lines = new Set<string>();
  rows.forEach((hunkRows, h) =>
    hunkRows.forEach((row, r) => {
      const line = rowLine(row, side);
      const point = { hunk: h, line: r };
      if (
        line !== null &&
        file.hunks[h].lines[line].kind === side &&
        compare(from, point) <= 0 &&
        compare(point, until) <= 0
      ) {
        lines.add(lineKey({ hunk: h, line }));
      }
    }),
  );
  return lines;
}

/** Whether the selection picks lines in this hunk (its button then reads "lines"). */
export function hasLinesIn(
  selection: LineSelection | null,
  zone: Zone,
  path: string,
  hunk: number,
): boolean {
  if (!selection || selection.zone !== zone || selection.path !== path) return false;
  return [...selection.lines].some((key) => key.startsWith(`${hunk}:`));
}

/** The hunks the selection touches, each with its picked lines, in file order. */
export function linePicks(file: FileDiff, selection: LineSelection): HunkPick[] {
  return file.hunks.flatMap((hunk, index) => {
    const lines = hunk.lines
      .map((_, line) => line)
      .filter((line) => selection.lines.has(lineKey({ hunk: index, line })));
    return lines.length ? [{ index, hunk, lines }] : [];
  });
}
