/** The rows `[start, end)` of a list the history renders. */
export interface RowRange {
  start: number;
  end: number;
}

/**
 * The rows of a list of `count` fixed-height rows to render (#129): those
 * in a view `viewport` px tall scrolled to `scrollTop`, plus `overscan` rows
 * on each side. The first row starts `listTop` px down the scrolling content.
 *
 * The `current` rows stay while they still hold half the overscan on each
 * side of the view, so scrolling re-renders every few rows, not every row.
 */
export function rowWindow(view: {
  scrollTop: number;
  viewport: number;
  listTop: number;
  rowHeight: number;
  count: number;
  overscan: number;
  current?: RowRange;
}): RowRange {
  const { scrollTop, viewport, listTop, rowHeight, count, overscan, current } = view;
  const top = scrollTop - listTop;
  const first = Math.min(count, Math.max(0, Math.floor(top / rowHeight)));
  const last = Math.min(count, Math.max(first, Math.ceil((top + viewport) / rowHeight)));
  const margin = Math.floor(overscan / 2);
  if (
    current &&
    current.end <= count &&
    current.start <= Math.max(0, first - margin) &&
    current.end >= Math.min(count, last + margin)
  ) {
    return current;
  }
  return { start: Math.max(0, first - overscan), end: Math.min(count, last + overscan) };
}
