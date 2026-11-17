import { WorkingDirCounts } from '../commands/commands';

/** The counts on the working-directory row: "3 unstaged · 1 staged", or "No changes". */
export function workingDirLabel(counts: WorkingDirCounts | null): string {
  if (!counts) return '';
  const parts = [
    counts.unstaged ? `${counts.unstaged} unstaged` : '',
    counts.staged ? `${counts.staged} staged` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'No changes';
}
