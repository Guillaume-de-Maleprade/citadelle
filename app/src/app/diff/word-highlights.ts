import { DiffLine } from '../commands/commands';
import { Token } from './syntax';

/**
 * Word highlights (spec §15, see `GLOSSARY.md`): the words that changed
 * between a removed line and the added line it is paired with. Runs on the
 * client, only for open diffs.
 */

/** A `[start, end)` range of character offsets in a line. */
export type CharRange = readonly [number, number];

/** A syntax token, or part of one, and whether it sits in a word highlight. */
export interface WordToken extends Token {
  word: boolean;
}

/** Lines longer than this get no word highlights. */
const MAX_LINE = 1000;
/** A pair with less of its text unchanged than this gets no word highlights. */
const MIN_UNCHANGED = 0.5;

const WORD_PARTS = /[\p{L}\p{N}_]+|\s+|./gsu;

/** Splits a line into words (letters, digits, `_`), whitespace runs and single punctuation characters. */
export function words(text: string): string[] {
  return text.match(WORD_PARTS) ?? [];
}

/**
 * The changed parts of a removed line and its paired added line, from an LCS
 * of their words. `null` when the pair is skipped: either line over 1,000
 * characters, or less than half of the pair's text unchanged.
 */
export function changedRanges(
  removed: string,
  added: string,
): { removed: CharRange[]; added: CharRange[] } | null {
  if (removed.length > MAX_LINE || added.length > MAX_LINE) return null;
  const a = words(removed);
  const b = words(added);
  const [keepA, keepB] = common(a, b);
  const kept = a.reduce((sum, word, i) => (keepA[i] ? sum + word.length : sum), 0);
  const total = removed.length + added.length;
  if (total > 0 && (2 * kept) / total < MIN_UNCHANGED) return null;
  return { removed: ranges(a, keepA), added: ranges(b, keepB) };
}

/**
 * Which words of `a` and of `b` are in their longest common subsequence.
 * The common prefix and suffix are matched first, so an insertion lands
 * after the words it repeats.
 */
function common(a: readonly string[], b: readonly string[]): [boolean[], boolean[]] {
  const keepA = a.map(() => false);
  const keepB = b.map(() => false);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    keepA[start] = keepB[start] = true;
    start++;
  }
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    keepA[--endA] = keepB[--endB] = true;
  }
  const n = endA - start;
  const m = endB - start;
  if (!n || !m) return [keepA, keepB];
  // lengths[i * (m + 1) + j]: the LCS of a[start + i..] and b[start + j..].
  const width = m + 1;
  const lengths = new Uint16Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i * width + j] =
        a[start + i] === b[start + j]
          ? lengths[(i + 1) * width + j + 1] + 1
          : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[start + i] === b[start + j]) {
      keepA[start + i++] = keepB[start + j++] = true;
    } else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) i++;
    else j++;
  }
  return [keepA, keepB];
}

/** The character ranges of the words not kept, neighbours merged. */
function ranges(parts: readonly string[], kept: readonly boolean[]): CharRange[] {
  const out: [number, number][] = [];
  let at = 0;
  parts.forEach((part, i) => {
    const end = at + part.length;
    if (!kept[i]) {
      const last = out.at(-1);
      if (last && last[1] === at) last[1] = end;
      else out.push([at, end]);
    }
    at = end;
  });
  return out;
}

/**
 * Each line's word highlights in a hunk, or `null` for none. Within each
 * change run the i-th removed line pairs with the i-th added line, as in
 * the split rows; unpaired, context and skipped lines get `null`.
 */
export function lineHighlights(lines: readonly DiffLine[]): (CharRange[] | null)[] {
  const out: (CharRange[] | null)[] = lines.map(() => null);
  let removed: number[] = [];
  let added: number[] = [];
  const flush = () => {
    for (let i = 0; i < Math.min(removed.length, added.length); i++) {
      const pair = changedRanges(lines[removed[i]].text, lines[added[i]].text);
      if (!pair) continue;
      out[removed[i]] = pair.removed;
      out[added[i]] = pair.added;
    }
    removed = [];
    added = [];
  };
  lines.forEach((line, index) => {
    if (line.kind === 'removed') removed.push(index);
    else if (line.kind === 'added') added.push(index);
    else flush();
  });
  flush();
  return out;
}

/** Cuts syntax tokens at the range edges, so a word highlight keeps the syntax colours. */
export function markWords(
  tokens: readonly Token[],
  ranges: readonly CharRange[] | null,
): WordToken[] {
  if (!ranges?.length) return tokens.map((token) => ({ ...token, word: false }));
  const out: WordToken[] = [];
  let at = 0;
  let r = 0;
  for (const token of tokens) {
    const end = at + token.text.length;
    let cut = at;
    while (cut < end) {
      while (r < ranges.length && ranges[r][1] <= cut) r++;
      const range = ranges[r];
      const inside = !!range && range[0] <= cut;
      const stop = Math.min(end, range ? (inside ? range[1] : range[0]) : end);
      out.push({ kind: token.kind, text: token.text.slice(cut - at, stop - at), word: inside });
      cut = stop;
    }
    at = end;
  }
  return out;
}
