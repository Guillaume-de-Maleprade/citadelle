import { DiffLine } from '../commands/commands';

export type ConflictTint = 'marker' | 'ours' | 'theirs' | '';

/** Tints the working-file lines, including diff3's optional base section. */
export function conflictTints(lines: readonly DiffLine[]): ConflictTint[] {
  let side: ConflictTint = '';
  return lines.map((line) => {
    // Removed lines belong to HEAD, rather than the working copy with markers.
    if (line.kind === 'removed') return '';
    const text = line.text;
    if (/^<{7,}(?: |$)/.test(text)) {
      side = 'ours';
      return 'marker';
    }
    if (/^\|{7,}(?: |$)/.test(text)) {
      side = '';
      return 'marker';
    }
    if (/^={7,}$/.test(text)) {
      side = 'theirs';
      return 'marker';
    }
    if (/^>{7,}(?: |$)/.test(text)) {
      side = '';
      return 'marker';
    }
    return side;
  });
}
