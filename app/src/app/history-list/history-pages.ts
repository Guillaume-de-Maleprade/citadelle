import { WritableSignal } from '@angular/core';

import { measureOpen } from '../refresh/open-timing';
import {
  Commands,
  Commit,
  FileCount,
  HISTORY_PAGE_SIZE,
  HistoryOrder,
  HistoryScope,
} from '../commands/commands';

/** The first `pages` pages of `scope` in `order`, stopping at a short one. */
export async function readPages(
  commands: Commands,
  scope: HistoryScope,
  order: HistoryOrder,
  pages: number,
): Promise<{ commits: Commit[]; complete: boolean }> {
  const commits: Commit[] = [];
  for (let i = 0; i < pages; i++) {
    const page = await commands.historyPage(scope, order, commits.length);
    commits.push(...page);
    if (page.length < HISTORY_PAGE_SIZE) return { commits, complete: true };
  }
  return { commits, complete: false };
}

/**
 * `commits` with the file counts of `counts` filled in, by SHA. A commit
 * whose count is missing or unchanged stays the same object.
 */
export function withFileCounts(commits: Commit[], counts: readonly FileCount[]): Commit[] {
  const files = new Map(counts.map((count) => [count.sha, count.files]));
  return commits.map((commit) => {
    const count = files.get(commit.sha);
    return count === undefined || count === commit.files ? commit : { ...commit, files: count };
  });
}

/**
 * The first page of a repo opening shows (read without file counts): fills
 * in the file counts of the rows loaded so far, while `current`. A failure
 * leaves their badges off until the next refresh reads the history again.
 */
export async function fillFileCounts(
  commands: Commands,
  pages: WritableSignal<Commit[]>,
  current: () => boolean,
): Promise<void> {
  if (!current()) return;
  measureOpen('history');
  const shas = pages().map((commit) => commit.sha);
  const counts = shas.length ? await commands.fileCounts(shas).catch(() => null) : null;
  if (counts && current()) pages.update((commits) => withFileCounts(commits, counts));
}
