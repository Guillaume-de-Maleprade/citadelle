/** Space kept between a floating card and the window edge. */
const EDGE = 8;
/** Space between a floating card and its anchor. */
const GAP = 6;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where a floating card of `size` goes for `anchor`: under it, left edges
 * aligned, flipped above when it doesn't fit below, and always inside the
 * window.
 */
export function placeBelow(
  anchor: Box,
  size: { width: number; height: number },
  view: { width: number; height: number },
): { x: number; y: number } {
  const x = Math.max(EDGE, Math.min(anchor.left, view.width - size.width - EDGE));
  const below = anchor.bottom + GAP;
  const above = anchor.top - GAP - size.height;
  if (below + size.height <= view.height - EDGE) return { x, y: below };
  if (above >= EDGE) return { x, y: above };
  return { x, y: Math.max(EDGE, Math.min(below, view.height - size.height - EDGE)) };
}
