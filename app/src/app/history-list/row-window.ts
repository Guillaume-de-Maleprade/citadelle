/** The rows `[start, end)` of a list the history renders. */
export interface RowRange {
  start: number;
  end: number;
}

/**
 * The rows of a list of `count` fixed-height rows to render (#129): those
 * in a view `viewport` px tall scrolled to `scrollTop`, plus `overscan` rows
 * on each side. The first row starts `listTop` px down the scrolling content.
 */
export function rowWindow(view: {
  scrollTop: number;
  viewport: number;
  listTop: number;
  rowHeight: number;
  count: number;
  overscan: number;
}): RowRange {
  const { scrollTop, viewport, listTop, rowHeight, count, overscan } = view;
  const top = scrollTop - listTop;
  const first = Math.min(count, Math.max(0, Math.floor(top / rowHeight)));
  const last = Math.min(count, Math.max(first, Math.ceil((top + viewport) / rowHeight)));
  return { start: Math.max(0, first - overscan), end: Math.min(count, last + overscan) };
}
