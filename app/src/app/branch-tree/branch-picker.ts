import { BranchTreeSnapshot, TreeRef } from '../commands/commands';
import { fuzzyFilter } from '../runs/fuzzy';

/** A branch the Create worktree picker lists (#182). */
export interface BranchOption {
  /** The full ref name: `refs/heads/<name>` or `refs/remotes/<name>`. */
  fullName: string;
  /** The name shown: `feat/x`, or `origin/feat/x` for a remote branch. */
  name: string;
  /** A remote-tracking branch: picking it makes a local tracking branch. */
  remote: boolean;
  /** The folder name of the worktree it is checked out in; `null` when it can be picked. */
  worktree: string | null;
  /** It is checked out in the worktree this tab shows. */
  here: boolean;
}

/** One titled group of the picker's list: Local, then Remote. */
export interface BranchGroup {
  title: 'Local' | 'Remote';
  options: BranchOption[];
}

/** A worktree's folder name: the last part of its path. */
export function worktreeFolder(path: string): string {
  return (
    path
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .at(-1) ?? path
  );
}

/** The local branch an option checks out: a remote one's name without the remote. */
export function localName(option: Pick<BranchOption, 'name' | 'remote'>): string {
  return option.remote ? option.name.slice(option.name.indexOf('/') + 1) : option.name;
}

/** `<remote>/HEAD`: the remote's default branch pointer, never a branch to check out. */
export function isRemoteHead(name: string): boolean {
  return /^[^/]+\/HEAD$/.test(name);
}

function byAvailability(a: BranchOption, b: BranchOption): number {
  return Number(a.worktree !== null) - Number(b.worktree !== null);
}

/**
 * The picker's branches: the local ones, then the remote ones with no local
 * twin (never `<remote>/HEAD`). In each, the ones that can be picked come
 * first, A to Z, then the ones checked out in a worktree.
 */
export function branchOptions(snapshot: BranchTreeSnapshot): BranchOption[] {
  const local = snapshot.refs.filter((ref) => ref.kind === 'local');
  const names = new Set(local.map((ref) => ref.name));
  const remote = snapshot.refs.filter(
    (ref) =>
      ref.kind === 'remote' &&
      !isRemoteHead(ref.name) &&
      !names.has(localName({ name: ref.name, remote: true })),
  );
  const option = (ref: TreeRef): BranchOption => {
    const at =
      ref.kind === 'local' ? snapshot.worktrees.find((w) => w.branch === ref.name) : undefined;
    return {
      fullName: ref.fullName,
      name: ref.name,
      remote: ref.kind === 'remote',
      worktree: at ? worktreeFolder(at.path) : null,
      here: at?.current ?? false,
    };
  };
  const sorted = (refs: TreeRef[]) =>
    refs.map(option).sort((a, b) => byAvailability(a, b) || a.name.localeCompare(b.name));
  return [...sorted(local), ...sorted(remote)];
}

/** The picker's groups with `query` applied, tighter matches first in each; empty groups dropped. */
export function branchGroups(options: readonly BranchOption[], query: string): BranchGroup[] {
  const group = (title: BranchGroup['title'], remote: boolean): BranchGroup => {
    const mine = options.filter((option) => option.remote === remote);
    const byName = new Map(mine.map((option) => [option.name, option]));
    return {
      title,
      options: fuzzyFilter(query, [...byName.keys()])
        .map((n) => byName.get(n)!)
        .sort(byAvailability),
    };
  };
  return [group('Local', false), group('Remote', true)].filter((g) => g.options.length > 0);
}

/** The picker's shown rows, in list order: the groups of `branchGroups`, flattened. */
export function shownOptions(options: readonly BranchOption[], query: string): BranchOption[] {
  return branchGroups(options, query).flatMap((g) => g.options);
}
