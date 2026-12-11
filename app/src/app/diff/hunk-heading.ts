import { Component, input } from '@angular/core';

import { FileDiff, Hunk } from '../commands/commands';
import { Tooltip } from '../tooltip/tooltip';

/** Set when the whole file is added or deleted, so its line numbers mean nothing. */
export type WholeFile = 'added' | 'deleted' | null;

/** Added (or untracked) and deleted files; `null` for any other change. */
export function wholeFile({ status }: FileDiff, untracked: boolean): WholeFile {
  if (untracked || status === 'A') return 'added';
  return status === 'D' ? 'deleted' : null;
}

/** A hunk header's text: the range in `label`, Git's function context muted in `context`. */
export interface HunkHeading {
  label: string;
  context: string;
  /** Git's `@@` line as it is, for the tooltip. */
  raw: string;
}

/** `@@ -18,8 +18,9 @@ fn main()`: a missing count is 1. */
const HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

/**
 * A hunk header's text (spec §15) in place of Git's raw `@@` line:
 * "New file · 185 lines" or "Deleted file · 40 lines" for a whole file,
 * else "Lines 18–26" in the new file, or in the old file when the hunk
 * only removes lines; "Line 18" for one line. A header it cannot read
 * shows as it is.
 */
export function hunkHeading({ header, lines }: Hunk, whole: WholeFile): HunkHeading {
  const match = HEADER.exec(header.trim());
  if (!match) return { label: header, context: '', raw: header };
  const count = (text: string | undefined) => (text === undefined ? 1 : Number(text));
  const [oldStart, oldCount] = [Number(match[1]), count(match[2])];
  const [newStart, newCount] = [Number(match[3]), count(match[4])];
  const context = match[5].trim();
  if (whole === 'added')
    return { label: `New file · ${lineCount(newCount)}`, context, raw: header };
  if (whole === 'deleted')
    return { label: `Deleted file · ${lineCount(oldCount)}`, context, raw: header };
  const adds = lines.some((line) => line.kind === 'added');
  const label = adds ? range(newStart, newCount) : range(oldStart, oldCount);
  return { label, context, raw: header };
}

function lineCount(count: number): string {
  return `${count} ${count === 1 ? 'line' : 'lines'}`;
}

function range(start: number, count: number): string {
  return count <= 1 ? `Line ${start}` : `Lines ${start}–${start + count - 1}`;
}

/** A hunk header's text in a file card: the range, the context muted, the raw line as tooltip. */
@Component({
  selector: 'app-hunk-heading',
  imports: [Tooltip],
  template: `<span [appTooltip]="heading().raw"
    ><span class="hunk-range">{{ heading().label }}</span>
    @if (heading().context) {
      <span class="hunk-context">{{ heading().context }}</span>
    }
  </span>`,
  styles: `
    .hunk-range {
      color: var(--text);
    }
    .hunk-context {
      margin-left: 8px;
      color: var(--muted);
    }
  `,
})
export class HunkHeadingText {
  readonly heading = input.required<HunkHeading>();
}
