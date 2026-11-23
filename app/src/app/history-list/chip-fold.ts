/** Widths, in pixels, of a history row's second line and what it holds. */
export interface ChipLine {
  /** The line's inner width. */
  line: number;
  /** The author name at its full width. */
  author: number;
  /** Each chip's width, in row order. */
  chips: number[];
  /** The `+N` pill's width. */
  pill: number;
  /** The space before each chip and the pill. */
  gap: number;
}

/**
 * How many chips stay shown (spec §14): chips never shrink, so they fold
 * from the last one into the pill; the author shrinks only once every chip
 * is folded.
 */
export function shownChips({ line, author, chips, pill, gap }: ChipLine): number {
  let used = author;
  for (let shown = 0; shown < chips.length; shown++) {
    used += gap + chips[shown];
    const rest = shown + 1 < chips.length ? gap + pill : 0;
    if (used + rest > line) return shown;
  }
  return chips.length;
}
