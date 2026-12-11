import { Service, computed, inject, signal } from '@angular/core';

import {
  BranchTreeSnapshot,
  Commands,
  Removal,
  Repo,
  TreeRef,
  Worktree,
} from '../commands/commands';
import { MenuEntry } from '../menus/menu-store';
import { NO_CHANGES } from '../refresh/repo-changes';
import { ViewSync } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { fuzzyFilter } from '../runs/fuzzy';
import { RunStore } from '../runs/run-store';
import { moveActive } from '../switchers/switcher-list';
import { TabStore, repoName } from '../tabs/tab-store';
import type { TreeNode } from './branch-tree-store';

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
}

/** One titled group of the picker's list: Local, then Remote. */
export interface BranchGroup {
  title: 'Local' | 'Remote';
  options: BranchOption[];
}

/** The Create worktree dialog's fields. */
export interface CreateWorktree {
  kind: 'create';
  /** Checks out an existing branch (`picked`), or creates `branch` at the current commit. */
  create: boolean;
  /** The new branch's name. */
  branch: string;
  /** The existing branch picked, by full ref name; `null` when none is. */
  picked: string | null;
  /** The highlighted row the arrows move and Enter picks; `null` when none is shown. */
  active: string | null;
  /** The picker's filter text. */
  query: string;
  folder: string;
  /** True once the folder was typed: it no longer follows the branch. */
  folderEdited: boolean;
  /** Every branch the picker lists, local ones first. */
  options: BranchOption[];
}

/** Remove anyway?, asked when the worktree has changes. */
export interface RemoveAnyway {
  kind: 'removeAnyway';
  path: string;
}

export type WorktreeDialog = CreateWorktree | RemoveAnyway;

/** The other worktree a local branch is checked out in, if any. */
export function checkedOutElsewhere(
  worktrees: readonly Worktree[],
  ref: Pick<TreeRef, 'kind' | 'name'>,
): Worktree | null {
  if (ref.kind !== 'local') return null;
  return worktrees.find((w) => !w.current && !w.missing && w.branch === ref.name) ?? null;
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

/**
 * The picker's branches: the local ones A to Z, each with the worktree it
 * is checked out in, then the remote ones with no local twin, never
 * `<remote>/HEAD`.
 */
export function branchOptions(snapshot: BranchTreeSnapshot): BranchOption[] {
  const byName = (a: TreeRef, b: TreeRef) => a.name.localeCompare(b.name);
  const local = snapshot.refs.filter((ref) => ref.kind === 'local').sort(byName);
  const names = new Set(local.map((ref) => ref.name));
  const remote = snapshot.refs
    .filter((ref) => ref.kind === 'remote' && !/^[^/]+\/HEAD$/.test(ref.name))
    .filter((ref) => !names.has(localName({ name: ref.name, remote: true })))
    .sort(byName);
  return [
    ...local.map((ref) => {
      const at = snapshot.worktrees.find((w) => w.branch === ref.name);
      return {
        fullName: ref.fullName,
        name: ref.name,
        remote: false,
        worktree: at ? worktreeFolder(at.path) : null,
      };
    }),
    ...remote.map((ref) => ({
      fullName: ref.fullName,
      name: ref.name,
      remote: true,
      worktree: null,
    })),
  ];
}

/** The picker's shown rows, in list order: the groups of `branchGroups`, flattened. */
function shownOptions(dialog: Pick<CreateWorktree, 'options' | 'query'>): BranchOption[] {
  return branchGroups(dialog.options, dialog.query).flatMap((g) => g.options);
}

/** The picker's groups with `query` applied, tighter matches first in each; empty groups dropped. */
export function branchGroups(options: readonly BranchOption[], query: string): BranchGroup[] {
  const group = (title: BranchGroup['title'], remote: boolean): BranchGroup => {
    const mine = options.filter((option) => option.remote === remote);
    const byName = new Map(mine.map((option) => [option.name, option]));
    return { title, options: fuzzyFilter(query, [...byName.keys()]).map((n) => byName.get(n)!) };
  };
  return [group('Local', false), group('Remote', true)].filter((g) => g.options.length > 0);
}

/**
 * Where a new worktree of `branch` goes by default: `../<repo>-<branch>`,
 * beside the repo's main working tree, a slash in the branch a dash.
 */
export function defaultWorktreeFolder(repo: Repo, branch: string): string {
  const common = repo.commonDir.replace(/[\\/]+$/, '');
  const holder = /[\\/]\.git$/i.test(common) ? common.replace(/[\\/]\.git$/i, '') : common;
  const parent = holder.replace(/[\\/][^\\/]*$/, '');
  return `${parent}/${repoName(repo)}-${branch.replace(/[\\/]/g, '-')}`;
}

/**
 * The Worktrees section's writes (#173): create, remove, prune and unlock
 * in the shown tab's repo, and opening a worktree in its own tab.
 */
@Service()
export class WorktreeStore {
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly runs = inject(RunStore);
  private readonly sync = inject(ViewSync);
  private readonly tabs = inject(TabStore);

  readonly dialog = signal<WorktreeDialog | null>(null);
  readonly writing = signal(false);

  /** The create dialog's picker list, filtered by its query. */
  readonly pickerGroups = computed((): BranchGroup[] => {
    const dialog = this.dialog();
    return dialog?.kind === 'create' ? branchGroups(dialog.options, dialog.query) : [];
  });

  /** Opens a worktree: its tab is shown, or a new tab opens. */
  async open(worktree: Pick<Worktree, 'path'>): Promise<void> {
    await this.tabs.open(worktree.path, 'new');
  }

  /** Why no worktree write can start now, `null` when one can. */
  busyReason(): string | null {
    if (!this.repos.repo()) return 'No repo is open';
    if (this.writing()) return 'A worktree write is running';
    const run = this.runs.active();
    return run ? `${run.label} is running` : null;
  }

  /** Why Remove is greyed for `worktree`, `null` when it can go. */
  removeReason(worktree: Worktree): string | null {
    if (worktree.main) return "The main worktree can't be removed";
    if (worktree.locked) return 'Unlock it first';
    if (worktree.current) return 'This tab shows it';
    return this.busyReason();
  }

  /**
   * Create worktree… and Check out in new worktree…: the dialog, on `ref`
   * picked when given, else on a new branch. With no branch to pick, it
   * opens on a new branch whatever `ref` is.
   */
  async openCreate(ref: Pick<TreeRef, 'kind' | 'name'> | null = null): Promise<void> {
    const repo = this.repos.repo();
    if (!repo) return;
    let options: BranchOption[];
    try {
      options = branchOptions(await this.commands.branchTree());
    } catch (error) {
      this.repos.toast.set(String(error));
      return;
    }
    // A remote branch the picker hides (it has a local twin) asks for that twin.
    const twin = ref?.kind === 'remote' ? localName({ name: ref.name, remote: true }) : null;
    const asked =
      options.find((o) => o.remote === (ref?.kind === 'remote') && o.name === ref?.name) ??
      options.find((o) => !o.remote && o.name === twin);
    const picked = (asked?.worktree === null ? asked : options.find((o) => !o.worktree)) ?? null;
    const create = ref === null || picked === null;
    this.dialog.set({
      kind: 'create',
      create,
      branch: '',
      picked: picked?.fullName ?? null,
      active: picked?.fullName ?? null,
      query: '',
      folder: create || !picked ? '' : defaultWorktreeFolder(repo, localName(picked)),
      folderEdited: false,
      options,
    });
  }

  /** Why Existing branch is greyed in `dialog`, `null` when a branch can be picked. */
  existingReason(dialog: CreateWorktree): string | null {
    return dialog.options.some((o) => o.worktree === null)
      ? null
      : 'Every branch is already checked out';
  }

  /** A change to the create dialog's fields; the folder follows the branch until typed. */
  edit(change: Partial<Pick<CreateWorktree, 'create' | 'branch' | 'folder'>>): void {
    const dialog = this.dialog();
    if (dialog?.kind !== 'create') return;
    if (change.create === false && this.existingReason(dialog) !== null) return;
    const next = { ...dialog, ...change };
    if (change.folder !== undefined) next.folderEdited = true;
    if (!next.create && !this.pickedOption(next)) {
      next.picked = this.firstPickable(next);
      next.active = next.picked;
    }
    this.follow(next);
  }

  /**
   * The picker's filter. The pick stays; the highlight stays on it while
   * shown, else goes to the first match that can be picked.
   */
  filter(query: string): void {
    const dialog = this.dialog();
    if (dialog?.kind !== 'create') return;
    const next = { ...dialog, query };
    if (!shownOptions(next).some((o) => o.fullName === next.picked && o.worktree === null))
      next.active = this.firstPickable(next);
    else next.active = next.picked;
    this.dialog.set(next);
  }

  /** Up or Down in the picker: the highlight goes to the next shown branch that can be picked. */
  move(delta: number): void {
    const dialog = this.dialog();
    if (dialog?.kind !== 'create') return;
    const shown = shownOptions(dialog);
    let at = shown.findIndex((o) => o.fullName === dialog.active);
    for (let step = 0; step < shown.length; step++) {
      at = moveActive(at < 0 && delta < 0 ? 0 : at, delta, shown.length);
      if (shown[at].worktree === null) {
        this.dialog.set({ ...dialog, active: shown[at].fullName });
        return;
      }
    }
  }

  /**
   * Enter in the filter: picks the highlighted branch and answers true. It
   * answers false, for the form's Create to run, when the highlight is
   * already picked or none is shown.
   */
  enter(): boolean {
    const dialog = this.dialog();
    if (dialog?.kind !== 'create' || dialog.active === null || dialog.active === dialog.picked)
      return false;
    const option = dialog.options.find((o) => o.fullName === dialog.active);
    if (option) this.pick(option);
    return option !== undefined;
  }

  /** Picks an existing branch, and highlights it; one checked out in a worktree can't be picked. */
  pick(option: BranchOption): void {
    const dialog = this.dialog();
    if (dialog?.kind !== 'create' || option.worktree !== null) return;
    this.follow({ ...dialog, picked: option.fullName, active: option.fullName });
  }

  /** The picked branch's option, `null` when none is picked. */
  pickedOption(dialog: CreateWorktree): BranchOption | null {
    return dialog.options.find((o) => o.fullName === dialog.picked) ?? null;
  }

  /** Why the create dialog's Create is greyed, `null` when it can run. */
  createReason(dialog: CreateWorktree): string | null {
    if (dialog.create) {
      if (!dialog.branch.trim()) return 'Name the new branch';
      if (dialog.options.some((o) => !o.remote && o.name === dialog.branch))
        return 'That branch exists';
    } else {
      const picked = this.pickedOption(dialog);
      if (!picked) return 'Pick a branch';
      if (picked.worktree !== null) return `Checked out in worktree ${picked.worktree}`;
    }
    if (!dialog.folder.trim()) return 'Pick a folder';
    return this.busyReason();
  }

  /**
   * The create dialog's Create: `git worktree add`, then the worktree opens
   * in its tab. A remote branch gets a local tracking branch of its name
   * without the remote.
   */
  async create(): Promise<void> {
    const dialog = this.dialog();
    if (dialog?.kind !== 'create' || this.createReason(dialog) !== null) return;
    this.dialog.set(null);
    const picked = dialog.create ? null : this.pickedOption(dialog);
    const upstream = picked?.remote ? picked.name : null;
    const branch = picked ? localName(picked) : dialog.branch;
    const create = picked === null || upstream !== null;
    const typed = dialog.folder.trim();
    // Git reads a relative folder from the repo root; the tab needs it whole.
    const absolute = /^([a-z]:)?[\\/]/i.test(typed);
    const path = absolute ? typed : `${this.repos.repo()?.root ?? '.'}/${typed}`;
    const command = upstream
      ? `git worktree add --track -b ${branch} ${path} ${upstream}`
      : create
        ? `git worktree add -b ${branch} ${path}`
        : `git worktree add ${path} ${branch}`;
    const work = () => this.commands.addWorktree({ path, branch, create, upstream });
    if (await this.write(command, work)) await this.open({ path });
  }

  /** The first branch that can be picked, filter applied; `null` when none. */
  private firstPickable(dialog: CreateWorktree): string | null {
    return shownOptions(dialog).find((o) => o.worktree === null)?.fullName ?? null;
  }

  /** Sets the dialog, its folder following the branch until typed in. */
  private follow(next: CreateWorktree): void {
    const repo = this.repos.repo();
    if (repo && !next.folderEdited) {
      const picked = this.pickedOption(next);
      const branch = next.create ? next.branch : picked ? localName(picked) : '';
      next.folder = branch ? defaultWorktreeFolder(repo, branch) : '';
    }
    this.dialog.set(next);
  }

  /**
   * Remove: one with uncommitted changes or untracked files asks Remove
   * anyway first; then its tab closes and `git worktree remove` runs.
   */
  async remove(worktree: Worktree): Promise<void> {
    if (this.removeReason(worktree) !== null) return;
    try {
      if (await this.commands.worktreeHasChanges(worktree.path)) {
        this.dialog.set({ kind: 'removeAnyway', path: worktree.path });
        return;
      }
    } catch (error) {
      this.repos.toast.set(String(error));
      return;
    }
    await this.removeNow(worktree.path, false);
  }

  /** Remove anyway confirmed: `git worktree remove --force`. */
  async removeAnyway(): Promise<void> {
    const dialog = this.dialog();
    if (dialog?.kind !== 'removeAnyway') return;
    this.dialog.set(null);
    await this.removeNow(dialog.path, true);
  }

  /** Closes the worktree's tab, then removes it; changes made meanwhile still ask. */
  private async removeNow(path: string, force: boolean): Promise<void> {
    const running = await this.tabs.closeWorkingTree(path);
    if (running) {
      this.repos.toast.set(`${running} is running in that worktree`);
      return;
    }
    let removal: Removal | null = null;
    await this.write(`git worktree remove ${force ? '--force ' : ''}${path}`, async () => {
      removal = await this.commands.removeWorktree(path, force);
    });
    if (removal === 'hasChanges') this.dialog.set({ kind: 'removeAnyway', path });
  }

  /** A missing worktree's Prune: `git worktree prune`. */
  prune(): Promise<boolean> {
    return this.write('git worktree prune', () => this.commands.pruneWorktrees());
  }

  unlock(worktree: Worktree): Promise<boolean> {
    return this.write(`git worktree unlock ${worktree.path}`, () =>
      this.commands.unlockWorktree(worktree.path),
    );
  }

  cancel(): void {
    this.dialog.set(null);
  }

  /**
   * A worktree row's menu: Open worktree, then Remove on a linked one,
   * Unlock on a locked one, Prune on a missing one.
   */
  menuEntries(worktree: Worktree): MenuEntry[] {
    if (worktree.missing)
      return [{ label: 'Prune', run: () => void this.prune(), greyed: () => this.busyReason() }];
    const entries: MenuEntry[] = [];
    if (!worktree.current)
      entries.push({ label: 'Open worktree', run: () => void this.open(worktree) });
    if (worktree.locked)
      entries.push({
        label: 'Unlock',
        run: () => void this.unlock(worktree),
        greyed: () => this.busyReason(),
      });
    else if (!worktree.main)
      entries.push({
        label: 'Remove',
        run: () => void this.remove(worktree),
        greyed: () => this.removeReason(worktree),
      });
    return entries;
  }

  /** The Worktrees section's rows: the folder name, its path in the tooltip. */
  nodes(worktrees: readonly Worktree[]): TreeNode[] {
    return worktrees.map((worktree) => ({
      id: `worktrees/${worktree.path}`,
      label: worktreeFolder(worktree.path),
      kind: 'worktree',
      children: [],
      worktree,
      count: 0,
    }));
  }

  /** Runs one write with refreshes held, then reads the refs again; false when it failed. */
  private async write(command: string, work: () => Promise<unknown>): Promise<boolean> {
    if (this.busyReason() !== null) return false;
    this.writing.set(true);
    const end = this.sync.suspend();
    try {
      await work();
      return true;
    } catch (error) {
      this.runs.reportWriteFailure('Worktrees', command, String(error), 'The repo was refreshed.');
      return false;
    } finally {
      this.writing.set(false);
      end({ ...NO_CHANGES, refs: true, index: true, workingTree: true });
    }
  }
}
