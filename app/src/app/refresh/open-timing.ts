/** The mark a repo opening starts with, for the `repo-open:*` measures. */
const OPEN_MARK = 'repo-open';

/** A repo starts opening: the `repo-open:*` measures count from here. */
export function markOpen(): void {
  performance.mark(OPEN_MARK);
}

/**
 * Records how long the repo opening took to reach `stage`, as a
 * `repo-open:<stage>` performance measure: `opened` (the backend opened it),
 * `history` (its first page shows) or `ready` (every first read is done).
 * `painted`: taken once the next frame is painted. DevTools and perf runs
 * read them.
 */
export function measureOpen(stage: string, painted = true): void {
  const measure = () => {
    try {
      performance.measure(`repo-open:${stage}`, OPEN_MARK);
    } catch {
      // No open mark (cleared): nothing to measure.
    }
  };
  if (painted) requestAnimationFrame(measure);
  else measure();
}
