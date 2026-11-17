/**
 * The active row after an arrow key in a switcher list: Down past the last
 * row wraps to the first, Up past the first to the last.
 */
export function moveActive(active: number, delta: number, length: number): number {
  if (length === 0) return 0;
  return (((active + delta) % length) + length) % length;
}
