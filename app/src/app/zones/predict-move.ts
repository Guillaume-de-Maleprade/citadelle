import { WorkingDirChanges, Zone, ZoneFile } from '../commands/commands';

/**
 * The zones as they will read once whole files move from `from` to the other
 * zone, drawn before git answers so Stage file / Unstage file feel instant.
 * The reload after the write replaces it, so it only has to be close:
 *
 * - A file already in the other zone (split across both) keeps that zone's
 *   entry, whose diff is stale until the reload.
 * - A staged rename stays put: unstaging it splits into a deletion and an
 *   untracked file, which only git can say.
 * - Staging an untracked file reads as an addition; unstaging an addition
 *   reads as an untracked file.
 */
export function predictMove(
  changes: WorkingDirChanges,
  from: Zone,
  paths: ReadonlySet<string>,
): WorkingDirChanges {
  const to: Zone = from === 'unstaged' ? 'staged' : 'unstaged';
  const moving = changes[from].filter((file) => paths.has(file.path) && file.oldPath === null);
  if (moving.length === 0) return changes;
  const gone = new Set(moving.map((file) => file.path));
  const present = new Set(changes[to].map((file) => file.path));
  const arriving: ZoneFile[] = moving
    .filter((file) => !present.has(file.path))
    .map((file) => ({ ...file, untracked: to === 'unstaged' && file.status === 'A' }));
  return {
    ...changes,
    [from]: changes[from].filter((file) => !gone.has(file.path)),
    [to]: [...changes[to], ...arriving].sort((a, b) =>
      a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
    ),
  };
}
