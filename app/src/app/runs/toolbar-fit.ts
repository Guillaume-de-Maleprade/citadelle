/**
 * How many toolbar actions show, in place order, before the ⋯ menu takes the
 * rest (spec §12): all of them when they fit in `available` pixels, else as
 * many as fit with room left for the ⋯ button.
 */
export function fitCount(
  widths: readonly number[],
  available: number,
  gap: number,
  moreWidth: number,
): number {
  const span = (count: number) =>
    widths.slice(0, count).reduce((sum, width) => sum + width, 0) + gap * Math.max(0, count - 1);
  if (span(widths.length) <= available) return widths.length;
  let count = 0;
  while (count < widths.length && span(count + 1) + gap + moreWidth <= available) count++;
  return count;
}
