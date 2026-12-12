import { BranchTreeSnapshot, Stash, TreeRef, Worktree } from '../commands/commands';
import { REF_PREFIX } from './branch-visibility';

export interface TreeNode {
  id: string;
  label: string;
  kind: 'section' | 'folder' | 'ref' | 'stash' | 'worktree';
  children: TreeNode[];
  ref?: TreeRef;
  stash?: Stash;
  worktree?: Worktree;
  count: number;
  /** A Local, Remotes or Tags section or folder row's refs prefix, such as
   * `refs/heads/feature/`: its eye sets them all (spec §19.2). */
  refPrefix?: string;
}
export interface TreeRow {
  node: TreeNode;
  depth: number;
  parent: string | null;
}

/** The row id of ref `fullName` in the section or Pinned group `prefix`. */
export const refNodeId = (prefix: string, fullName: string) => `${prefix}/${fullName}`;
/** The row id of folder `path` (`feat/ui`) in the section or Pinned group `prefix`. */
export const folderNodeId = (prefix: string, path: string) => `${prefix}/folder/${path}`;

/** Branches precede folders at every level; each group is alphabetic.
 * `refPrefix`, the refs' common full-name start, gives folders their eye. */
function group(refs: TreeRef[], prefix: string, refPrefix?: string, path = ''): TreeNode[] {
  const leaves: TreeNode[] = [];
  const folders = new Map<string, TreeRef[]>();
  for (const ref of refs) {
    const relative = ref.name.slice(path.length);
    const slash = relative.indexOf('/');
    if (slash < 0)
      leaves.push({
        id: refNodeId(prefix, ref.fullName),
        label: relative,
        kind: 'ref',
        ref,
        children: [],
        count: 0,
      });
    else {
      const folder = relative.slice(0, slash);
      folders.set(folder, [...(folders.get(folder) ?? []), ref]);
    }
  }
  leaves.sort((a, b) => a.label.localeCompare(b.label));
  return [
    ...leaves,
    ...[...folders]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, refs]): TreeNode => ({
        id: folderNodeId(prefix, `${path}${label}`),
        label,
        kind: 'folder',
        count: refs.length,
        children: group(refs, prefix, refPrefix, `${path}${label}/`),
        ...(refPrefix && { refPrefix: `${refPrefix}${path}${label}/` }),
      })),
  ];
}

/** The branch tree's sections, from the repo's refs, stashes and
 * worktrees, with the pinned refs' full names and the worktree rows. */
export function buildTree(
  snapshot: BranchTreeSnapshot,
  pins: readonly string[],
  worktrees: TreeNode[],
): TreeNode[] {
  const refs = snapshot.refs;
  const sections: TreeNode[] = [];
  const section = (
    id: string,
    label: string,
    children: TreeNode[],
    count: number,
    refPrefix?: string,
  ): TreeNode => ({
    id,
    label,
    kind: 'section',
    children,
    count,
    ...(refPrefix && { refPrefix }),
  });
  const pinned = refs.filter((ref) => pins.includes(ref.fullName) && ref.kind !== 'tag');
  if (pinned.length)
    sections.push(section('pinned', 'Pinned', group(pinned, 'pinned'), pinned.length));
  for (const [kind, id, label] of [
    ['local', 'local', 'Local'],
    ['remote', 'remotes', 'Remotes'],
    ['tag', 'tags', 'Tags'],
  ] as const) {
    const refPrefix = REF_PREFIX[kind];
    const matching = refs.filter((ref) => ref.kind === kind);
    sections.push(section(id, label, group(matching, id, refPrefix), matching.length, refPrefix));
  }
  sections.push(
    section(
      'stashes',
      'Stashes',
      snapshot.stashes.map((stash) => ({
        id: `stashes/${stash.name}`,
        label: `${stash.name}: ${stash.subject}`,
        kind: 'stash',
        children: [],
        stash,
        count: 0,
      })),
      snapshot.stashes.length,
    ),
  );
  sections.push(section('worktrees', 'Worktrees', worktrees, worktrees.length));
  return sections;
}
