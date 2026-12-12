import { Service, computed, inject, signal } from '@angular/core';

import { Commands, Removal, Repo, TreeRef, Worktree } from '../commands/commands';
import { MenuEntry } from '../menus/menu-store';
import { NO_CHANGES } from '../refresh/repo-changes';
import { ViewSync } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { moveActive } from '../switchers/switcher-list';
import { TabStore, repoName } from '../tabs/tab-store';
import {
  BranchGroup,
  BranchOption,
  branchGroups,
  branchOptions,
  localName,
  shownOptions,
  worktreeFolder,
} from './branch-picker';
import type { TreeNode } from './branch-tree-store';

/** The Create worktree dialog's fields. */
export interface CreateWorktree {
  kind: 'create';
  /** Checks out an existing branch (`picked`), or creates `branch` at the current commit. */
  create: boolean;
  /** The new branch's name. */
  branch: string;
  /** The existing branch picked, by full ref name; `null` when none is. */
  picked: string | null;
  /** The branch field's list is open (a combobox: closed, the field shows the pick). */
  open: boolean;
  /** The open list's highlighted row, that Enter picks; `null` when none is shown. */
  active: string | null;
  /** The text typed in the branch field while its list is open: the filter. */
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
   * Create worktree… and Check out in new worktree…: the dialog on
   * Existing branch, `ref` picked when given, else the first branch that
   * can be picked. A remote branch with a local twin picks the twin. With
   * no branch to pick, it opens on New branch.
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
    const twin = ref?.kind === 'remote' ? localName({ name: ref.name, remote: true }) : null;
    const asked =
      options.find((o) => o.remote === (ref?.kind === 'remote') && o.name === ref?.name) ??
      options.find((o) => !o.remote && o.name === twin);
    const picked = (asked?.worktree === null ? asked : options.find((o) => !o.worktree)) ?? null;
    this.dialog.set({
      kind: 'create',
      create: picked === null,
      branch: '',
      picked: picked?.fullName ?? null,
      open: false,
      active: null,
      query: '',
      folder: picked ? defaultWorktreeFolder(repo, localName(picked)) : '',
      folderEdited: false,
      options,
    });
  }

  /** The create dialog's branch list, filtered by its query; empty while it is closed. */
  readonly pickerGroups = computed((): BranchGroup[] => {
    const dialog = this.dialog();
    return dialog?.kind === 'create' && dialog.open
      ? branchGroups(dialog.options, dialog.query)
      : [];
  });

  /** Why Existing branch is greyed in `dialog`, `null` when a branch can be picked. */
  existingReason(dialog: CreateWorktree): string | null {
    return dialog.options.some((o) => o.worktree === null)
      ? null
      : 'Every branch is already checked out';
  }

  /** A change to the create dialog's fields; the folder follows the branch until typed. */
  edit(change: Partial<Pick<CreateWorktree, 'create' | 'branch' | 'folder'>>): void {
    const dialog = this.createDialog();
    if (!dialog) return;
    if (change.create === false && this.existingReason(dialog) !== null) return;
    const next = { ...dialog, ...change, open: false, query: '' };
    if (change.folder !== undefined) next.folderEdited = true;
    if (!next.create && !this.pickedOption(next))
      next.picked = next.options.find((o) => o.worktree === null)?.fullName ?? null;
    this.follow(next);
  }

  /** Opens the branch list, unfiltered, on the pick. */
  openList(): void {
    const dialog = this.createDialog();
    if (!dialog || dialog.open) return;
    this.dialog.set({ ...dialog, open: true, query: '', active: this.highlight(dialog, '') });
  }

  /** Closes the branch list; the pick stays. */
  closeList(): void {
    const dialog = this.createDialog();
    if (dialog?.open) this.dialog.set({ ...dialog, open: false, query: '', active: null });
  }

  /** Typing in the branch field: the list opens, filtered, the pick highlighted while shown. */
  type(query: string): void {
    const dialog = this.createDialog();
    if (dialog)
      this.dialog.set({ ...dialog, open: true, query, active: this.highlight(dialog, query) });
  }

  /** Up or Down: opens the list, or moves its highlight to the next shown branch that can be picked. */
  move(delta: number): void {
    const dialog = this.createDialog();
    if (!dialog) return;
    if (!dialog.open) return this.openList();
    const shown = shownOptions(dialog.options, dialog.query);
    let at = shown.findIndex((o) => o.fullName === dialog.active);
    for (let step = 0; step < shown.length; step++) {
      at = moveActive(at < 0 && delta < 0 ? 0 : at, delta, shown.length);
      if (shown[at].worktree === null) {
        this.dialog.set({ ...dialog, active: shown[at].fullName });
        return;
      }
    }
  }

  /** The pointer over a row of the open list highlights it, unless it can't be picked. */
  hover(option: BranchOption): void {
    const dialog = this.createDialog();
    if (dialog?.open && option.worktree === null)
      this.dialog.set({ ...dialog, active: option.fullName });
  }

  /**
   * Enter in the branch field. With the list open it picks the highlighted
   * branch (or just closes the list when none is shown) and answers true;
   * with the list closed it answers false, for the form's Create to run.
   */
  enter(): boolean {
    const dialog = this.createDialog();
    if (!dialog?.open) return false;
    const option = dialog.options.find((o) => o.fullName === dialog.active);
    if (option) this.pick(option);
    else this.closeList();
    return true;
  }

  /** Esc in the branch field: closes the open list and answers true; false lets Esc close the dialog. */
  escape(): boolean {
    if (!this.createDialog()?.open) return false;
    this.closeList();
    return true;
  }

  /** Picks an existing branch and closes the list; one checked out in a worktree can't be picked. */
  pick(option: BranchOption): void {
    const dialog = this.createDialog();
    if (!dialog || option.worktree !== null) return;
    this.follow({ ...dialog, picked: option.fullName, open: false, query: '', active: null });
  }

  /** The empty folder field's hint: where the default folder goes. */
  folderHint(): string {
    const repo = this.repos.repo();
    return repo ? `../${repoName(repo)}-<branch>` : '';
  }

  /** Reset: the folder follows the branch again. */
  resetFolder(): void {
    const dialog = this.createDialog();
    if (dialog) this.follow({ ...dialog, folderEdited: false });
  }

  /** The picked branch's option, `null` when none is picked. */
  pickedOption(dialog: CreateWorktree): BranchOption | null {
    return dialog.options.find((o) => o.fullName === dialog.picked) ?? null;
  }

  /** What Create will do, in one line; `null` until there is a branch and a folder. */
  summary(dialog: CreateWorktree): string | null {
    const folder = dialog.folder.trim() ? worktreeFolder(dialog.folder.trim()) : null;
    if (!folder) return null;
    if (dialog.create) {
      const branch = dialog.branch.trim();
      return branch ? `Creates branch ${branch} at the current commit, in folder ${folder}` : null;
    }
    const picked = this.pickedOption(dialog);
    if (!picked) return null;
    return picked.remote
      ? `Creates branch ${localName(picked)}, tracking ${picked.name}, in folder ${folder}`
      : `Checks out ${picked.name} in folder ${folder}`;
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

  /** The reason the dialog shows under its fields: not the ones for a field still untouched. */
  shownReason(dialog: CreateWorktree): string | null {
    const reason = this.createReason(dialog);
    return reason === 'Name the new branch' || reason === 'Pick a branch' ? null : reason;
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
    // Shown when the write fails; the same three forms as `Repo::add_worktree`.
    const command = upstream
      ? `git worktree add --track -b ${branch} ${path} ${upstream}`
      : create
        ? `git worktree add -b ${branch} ${path}`
        : `git worktree add ${path} ${branch}`;
    const work = () => this.commands.addWorktree({ path, branch, create, upstream });
    if (await this.write(command, work)) await this.open({ path });
  }

  /** The create dialog, `null` when another dialog or none is shown. */
  private createDialog(): CreateWorktree | null {
    const dialog = this.dialog();
    return dialog?.kind === 'create' ? dialog : null;
  }

  /** The row to highlight for `query`: the pick while shown, else the first that can be picked. */
  private highlight(dialog: CreateWorktree, query: string): string | null {
    const shown = shownOptions(dialog.options, query).filter((o) => o.worktree === null);
    return (shown.find((o) => o.fullName === dialog.picked) ?? shown[0])?.fullName ?? null;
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
