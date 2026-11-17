/**
 * The span of the tightest match of `query` as a subsequence of `text`
 * (ignoring case), or `null` when a letter is missing.
 */
export function span(query: string, text: string): number | null {
  let best: number | null = null;
  for (let start = text.indexOf(query[0]); start >= 0; start = text.indexOf(query[0], start + 1)) {
    let at = start;
    for (let i = 1; i < query.length && at >= 0; i++) at = text.indexOf(query[i], at + 1);
    if (at < 0) break;
    const length = at - start + 1;
    if (best === null || length < best) best = length;
  }
  return best;
}

/**
 * The items holding `query` as a subsequence, ignoring case; tighter matches
 * first, ties in the given order. An empty query keeps every item.
 */
export function fuzzyFilter(query: string, items: readonly string[]): string[] {
  const q = query.toLowerCase();
  if (!q) return [...items];
  return items
    .map((item) => ({ item, span: span(q, item.toLowerCase()) }))
    .filter((match): match is { item: string; span: number } => match.span !== null)
    .sort((a, b) => a.span - b.span)
    .map((match) => match.item);
}
