import {
  Commands,
  Commit,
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
