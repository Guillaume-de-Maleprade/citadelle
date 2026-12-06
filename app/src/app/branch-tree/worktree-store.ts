import { Service, inject, signal } from '@angular/core';

import { Commands, Removal, Repo, TreeRef, Worktree } from '../commands/commands';
import { MenuEntry } from '../menus/menu-store';
import { NO_CHANGES } from '../refresh/repo-changes';
import { ViewSync } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { TabStore, repoName } from '../tabs/tab-store';
import type { TreeNode } from './branch-tree-store';

/** The Create worktree dialog's fields. */
export interface CreateWorktree {
  kind: 'create';
  /** Checks out an existing branch, or creates `branch` at the current commit. */
  create: boolean;
  branch: string;
  folder: string;
  /** True once the folder was typed: it no longer follows the branch. */
  folderEdited: boolean;
  /** The local branches an existing-branch pick offers. */
  branches: string[];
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
   * Create worktree… and Check out in new worktree…: the dialog, on
   * `branch` when given, else on a new branch.
   */
  async openCreate(branch: string | null = null): Promise<void> {
    const repo = this.repos.repo();
    if (!repo) return;
    let branches: string[] = [];
    try {
      branches = (await this.commands.localBranches()).sort((a, b) => a.localeCompare(b));
    } catch (error) {
      this.repos.toast.set(String(error));
      return;
    }
    this.dialog.set({
      kind: 'create',
      create: branch === null,
      branch: branch ?? '',
      folder: branch === null ? '' : defaultWorktreeFolder(repo, branch),
      folderEdited: false,
      branches,
    });
  }

  /** A change to the create dialog's fields; the folder follows the branch until typed. */
  edit(change: Partial<Pick<CreateWorktree, 'create' | 'branch' | 'folder'>>): void {
    const dialog = this.dialog();
    const repo = this.repos.repo();
    if (dialog?.kind !== 'create' || !repo) return;
    const next = { ...dialog, ...change };
    if (change.folder !== undefined) next.folderEdited = true;
    else if (!next.folderEdited)
      next.folder = next.branch ? defaultWorktreeFolder(repo, next.branch) : '';
    this.dialog.set(next);
  }

  /** Why the create dialog's Create is greyed, `null` when it can run. */
  createReason(dialog: CreateWorktree): string | null {
    if (!dialog.branch.trim()) return dialog.create ? 'Name the new branch' : 'Pick a branch';
    if (!dialog.create && !dialog.branches.includes(dialog.branch)) return 'No such branch';
    if (dialog.create && dialog.branches.includes(dialog.branch)) return 'That branch exists';
    if (!dialog.folder.trim()) return 'Pick a folder';
    return this.busyReason();
  }

  /** The create dialog's Create: `git worktree add`, then the worktree opens in its tab. */
  async create(): Promise<void> {
    const dialog = this.dialog();
    if (dialog?.kind !== 'create' || this.createReason(dialog) !== null) return;
    this.dialog.set(null);
    const { branch, create } = dialog;
    const typed = dialog.folder.trim();
    // Git reads a relative folder from the repo root; the tab needs it whole.
    const absolute = /^([a-z]:)?[\\/]/i.test(typed);
    const path = absolute ? typed : `${this.repos.repo()?.root ?? '.'}/${typed}`;
    const command = create
      ? `git worktree add -b ${branch} ${path}`
      : `git worktree add ${path} ${branch}`;
    if (await this.write(command, () => this.commands.addWorktree({ path, branch, create })))
      await this.open({ path });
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
      label:
        worktree.path
          .replace(/[\\/]+$/, '')
          .split(/[\\/]/)
          .at(-1) ?? worktree.path,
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
