import { FileDiff, HunkPick, Zone } from '../commands/commands';

/** A line of a file's diff: its hunk and its index in that hunk. */
export interface LinePoint {
  hunk: number;
  line: number;
}

/**
 * Lines picked in the gutter (spec §16.2): inside one file of one zone, maybe
 * across hunks. Immutable: every gesture returns a new value.
 */
export interface LineSelection {
  zone: Zone;
  path: string;
  /** Where a Shift-click or a drag range starts. */
  anchor: LinePoint;
  /** The picked lines, as `lineKey` values. */
  lines: ReadonlySet<string>;
}

export function lineKey({ hunk, line }: LinePoint): string {
  return `${hunk}:${line}`;
}

/** Only added and removed lines can be picked: context moves with them. */
function isChange(file: FileDiff, { hunk, line }: LinePoint): boolean {
  const kind = file.hunks[hunk]?.lines[line]?.kind;
  return kind === 'added' || kind === 'removed';
}

/** Click (or the start of a drag): this one line. A context line picks nothing. */
export function pickLine(zone: Zone, file: FileDiff, at: LinePoint): LineSelection | null {
  if (!isChange(file, at)) return null;
  return { zone, path: file.path, anchor: at, lines: new Set([lineKey(at)]) };
}

/**
 * Shift-click or drag: every changed line from the anchor to `to`, in file
 * order, across hunks. A selection in another file or zone starts over.
 */
export function extendLines(
  selection: LineSelection | null,
  zone: Zone,
  file: FileDiff,
  to: LinePoint,
): LineSelection | null {
  if (!selection || selection.zone !== zone || selection.path !== file.path) {
    return pickLine(zone, file, to);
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
  return { ...selection, lines };
}

function compare(a: LinePoint, b: LinePoint): number {
  return a.hunk - b.hunk || a.line - b.line;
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
