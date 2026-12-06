import {
  Service,
  WritableSignal,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';

import { Commands, Repo, SavedTabs } from '../commands/commands';
import { CommitText } from '../commit-box/commit-text';
import { ConfigStore } from '../config-store';
import { ViewSync } from '../refresh/view-sync';
import { KeptView } from '../refresh/repo-views';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import {
  Tab,
  TabRow,
  addToGroup,
  addToNewGroup,
  closeTab,
  editGroup,
  emptyTab,
  groupWith,
  moveGroup,
  moveTab,
  normalize,
  removeFromGroup,
  setCollapsed,
  stepTab,
  tabAt,
  ungroup,
} from './tab-row';
import type { GroupColor } from './tab-row';

/** Closing tabs with a run going asks first. */
export interface PendingClose {
  ids: number[];
  /** The label of the run going, for "<label> is running. Close and stop it?". */
  label: string;
}

/** Where a picked repo opens: in the shown empty tab, or in a new tab. */
export type OpenWhere = 'current' | 'new';

/**
 * The window's tabs (`docs/spec/tabs.md`): one repo per tab, the shown tab's
 * repo open in `RepoStore`, background tabs watched and only marked as
 * changed, the row saved in app state.
 */
@Service()
export class TabStore {
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly runs = inject(RunStore);
  private readonly text = inject(CommitText);
  private readonly sync = inject(ViewSync);
  private readonly config = inject(ConfigStore);

  readonly row = signal<TabRow>({ tabs: [], groups: [], shown: 0 });
  /** Each tab's repo once located, by tab id: a worktree of it opens this tab. */
  private readonly located = signal<ReadonlyMap<number, Repo>>(new Map());
  /** Tabs whose folder is gone or no longer a repo: the Missing state. */
  readonly missing = signal<ReadonlySet<number>>(new Set());
  /** Background tabs whose repo changed since they last showed: the dot. */
  readonly changed = signal<ReadonlySet<number>>(new Set());
  readonly pendingClose = signal<PendingClose | null>(null);
  readonly shown = computed(
    () => this.row().tabs.find((tab) => tab.id === this.row().shown) ?? null,
  );

  /** True once the saved tabs are restored: from then on every change is saved. */
  private readonly restored = signal(false);
  /** Each tab's history view while another tab shows. */
  private readonly views = new Map<number, KeptView>();
  private nextId = 1;
  /** Bumped by every display, so a late one doesn't resume a run's suspension. */
  private displays = 0;

  constructor() {
    this.sync.elsewhere.subscribe((root) => this.markChanged(root));
    this.runs.runEnded.subscribe((root) => this.markChanged(root));
    effect(() => {
      const row = this.row();
      if (!this.restored()) return;
      untracked(() => void this.commands.saveTabs(toSaved(row)).catch(() => undefined));
    });
  }

  /** The tab's working tree root, once located. */
  rootOf(tab: Tab): string | null {
    return this.located().get(tab.id)?.root ?? tab.path;
  }

  /** A tab's tooltip: its root, and for a linked worktree `<path> · worktree of <repo>`. */
  tooltipOf(tab: Tab): string {
    const repo = this.located().get(tab.id);
    const root = this.rootOf(tab) ?? 'New tab';
    return repo && isLinkedWorktree(repo) ? `${root} · worktree of ${repoName(repo)}` : root;
  }

  /**
   * Startup: the git check, then the saved tabs (an empty tab when none),
   * each repo located and watched, then the path the app was started on (in
   * the shown tab when it is empty, else a new one), or else the saved shown
   * tab (spec §11, §28.2). A path a later launch forwards opens the same way.
   */
  async start(): Promise<void> {
    void this.commands.onOpenPath((path) => void this.open(path, 'current'));
    await this.repos.start();
    const saved = await this.commands.loadTabs().catch((): SavedTabs | null => null);
    const tabs = (saved?.tabs ?? []).map((tab) => ({ ...tab, id: this.nextId++ }));
    const shown = tabs[saved?.shown ?? 0]?.id ?? 0;
    this.row.set(normalize({ tabs, groups: saved?.groups ?? [], shown }, this.nextId++));
    if (!this.repos.gitChecked() || this.repos.gitProblem()) return;
    await Promise.all(this.row().tabs.map((tab) => this.locate(tab)));
    this.restored.set(true);
    const launch = await this.commands.launchPath().catch(() => null);
    const displays = this.displays;
    if (launch !== null) await this.open(launch, 'current');
    // Nothing displayed yet (no launch path, or its tab is the shown one),
    // unless the launch path was not a repo: its toast stays.
    if (this.displays === displays && !this.repos.toast()) await this.display(this.row().shown);
  }

  /**
   * Opens the working tree holding `path`: its tab, when it has one, is
   * shown; otherwise it fills the shown empty tab (`current`) or a new tab at
   * the end. A worktree of a repo that already has a tab joins that tab's
   * group, when Group worktree tabs is on (#173). Not a repo: a toast.
   */
  async open(path: string, where: OpenWhere): Promise<void> {
    if (!this.repos.gitChecked() || this.repos.gitProblem()) return;
    let repo: Repo;
    try {
      repo = await this.commands.watchRepo(path);
    } catch (message) {
      this.repos.toast.set(String(message));
      return;
    }
    const holding = [...this.located()].find(([, other]) => samePath(other.root, repo.root));
    if (holding) {
      await this.show(holding[0]);
      return;
    }
    const current = this.shown();
    const id = where === 'current' && current?.path === null ? current.id : this.nextId++;
    const sibling = this.siblingOf(repo);
    this.located.update((located) => new Map(located).set(id, repo));
    this.update((row) => {
      const opened =
        id === current?.id
          ? {
              ...row,
              tabs: row.tabs.map((tab) => (tab.id === id ? { ...tab, path: repo.root } : tab)),
            }
          : { ...row, tabs: [...row.tabs, { id, path: repo.root, group: null }], shown: id };
      return sibling === null ? opened : groupWith(opened, id, sibling, repoName(repo));
    });
    if (id === current?.id) await this.display(id);
  }

  /**
   * The tab a new tab of `repo` groups with: another working tree of the
   * same repo, the first one in a group else the first one; `null` with
   * Group worktree tabs off.
   */
  private siblingOf(repo: Repo): number | null {
    if (!this.config.groupWorktreeTabs()) return null;
    const located = this.located();
    const same = this.row().tabs.filter((tab) => located.get(tab.id)?.commonDir === repo.commonDir);
    return (same.find((tab) => tab.group !== null) ?? same[0])?.id ?? null;
  }

  /** Open folder…: the folder picker, then `open`. */
  async openFolder(where: OpenWhere): Promise<void> {
    if (!this.repos.gitChecked() || this.repos.gitProblem()) return;
    const path = await this.commands.pickFolder();
    if (path !== null) await this.open(path, where);
  }

  /** Ctrl+T and `+`: a new empty tab at the end. */
  newTab(): Promise<void> {
    const id = this.nextId++;
    return this.update((row) => ({ ...row, tabs: [...row.tabs, emptyTab(id)], shown: id }));
  }

  show(id: number): Promise<void> {
    return this.update((row) =>
      row.tabs.some((tab) => tab.id === id) ? { ...row, shown: id } : row,
    );
  }

  /** Ctrl+Tab and Ctrl+Shift+Tab. */
  step(delta: 1 | -1): Promise<void> {
    return this.show(stepTab(this.row(), delta));
  }

  /** Alt+1 … Alt+9. */
  goTo(position: number): Promise<void> {
    const id = tabAt(this.row(), position);
    return id === null ? Promise.resolve() : this.show(id);
  }

  /** Ctrl+W and ✕: closes the tab, asking first when a run is going in it. */
  close(id: number): Promise<void> {
    return this.closeTabs([id]);
  }

  /** The chip menu's Close group: closes all its tabs, asking first when one has a run going. */
  closeGroup(group: number): Promise<void> {
    const ids = this.row()
      .tabs.filter((tab) => tab.group === group)
      .map((tab) => tab.id);
    return this.closeTabs(ids);
  }

  /** "Close and stop it?" confirmed: the runs are killed and the tabs close. */
  confirmClose(): Promise<void> {
    const pending = this.pendingClose();
    this.pendingClose.set(null);
    return pending ? this.removeTabs(pending.ids) : Promise.resolve();
  }

  cancelClose(): void {
    this.pendingClose.set(null);
  }

  /** The chip: collapses or expands its group; focus leaves a collapsing group. */
  setCollapsed(group: number, collapsed: boolean): Promise<void> {
    return this.update((row, fresh) => setCollapsed(row, group, collapsed, fresh()));
  }

  /** Add to new group; answers the new group's id, for its editor to open. */
  async addToNewGroup(id: number): Promise<number | null> {
    await this.update((row) => addToNewGroup(row, id));
    return this.row().tabs.find((tab) => tab.id === id)?.group ?? null;
  }

  addToGroup(id: number, group: number): Promise<void> {
    return this.update((row) => addToGroup(row, id, group));
  }

  removeFromGroup(id: number): Promise<void> {
    return this.update((row) => removeFromGroup(row, id));
  }

  ungroup(group: number): Promise<void> {
    return this.update((row) => ungroup(row, group));
  }

  /** Names a group; the editor saves the name as typed and trims it when it closes. */
  rename(group: number, name: string): Promise<void> {
    return this.update((row) => editGroup(row, group, { name }));
  }

  recolor(group: number, color: GroupColor): Promise<void> {
    return this.update((row) => editGroup(row, group, { color }));
  }

  /** A dragged tab dropped at `index` of the row without it; `into` joins that group. */
  move(id: number, index: number, into?: number | null): Promise<void> {
    return this.update((row) => {
      const moved = moveTab(row, id, index, into);
      return sameOrder(moved, row) ? row : moved;
    });
  }

  /** A dragged group dropped, as one block, at `index` of the row without its tabs. */
  moveGroup(group: number, index: number): Promise<void> {
    return this.update((row) => {
      const moved = moveGroup(row, group, index);
      return sameOrder(moved, row) ? row : moved;
    });
  }

  /**
   * Closes the tab holding working tree `root`, if any, before a worktree
   * remove; refused while a run is going in it, answering the run's label.
   */
  async closeWorkingTree(root: string): Promise<string | null> {
    const held = [...this.located()].find(([, repo]) => samePath(repo.root, root));
    if (!held) return null;
    const run = this.runs.runningIn(held[1].root);
    if (run) return run.label;
    await this.removeTabs([held[0]]);
    return null;
  }

  private closeTabs(ids: number[]): Promise<void> {
    const running = ids
      .map((id) => this.located().get(id))
      .map((repo) => (repo ? this.runs.runningIn(repo.root) : null))
      .find((run) => run !== null);
    if (running) {
      this.pendingClose.set({ ids, label: running.label });
      return Promise.resolve();
    }
    return this.removeTabs(ids);
  }

  /** Closes the tabs: their runs killed, their watches and commit box text dropped. */
  private async removeTabs(ids: number[]): Promise<void> {
    for (const id of ids) {
      const repo = this.located().get(id);
      if (repo) {
        if (this.runs.runningIn(repo.root)) void this.runs.stopIn(repo.root);
        void this.commands.unwatchRepo(repo.root);
        this.text.drop(repo.root);
      }
      this.views.delete(id);
      this.forget(id);
    }
    await this.update((row, fresh) => ids.reduce((left, id) => closeTab(left, id, fresh()), row));
  }

  /**
   * Applies a change to the row; `fresh` gives the id an empty tab it opens
   * takes. When the shown tab changes, the old one's view is kept and the
   * new one displayed.
   */
  private async update(change: (row: TabRow, fresh: () => number) => TabRow): Promise<void> {
    const before = this.row();
    const fresh = this.nextId;
    const after = change(before, () => fresh);
    if (after.tabs.some((tab) => tab.id === fresh)) this.nextId++;
    if (after === before) return;
    this.row.set(after);
    if (after.shown === before.shown) return;
    if (this.repos.repo() && after.tabs.some((tab) => tab.id === before.shown))
      this.views.set(before.shown, this.repos.views.save());
    await this.display(after.shown);
  }

  /** Shows tab `id`'s repo in the window, or none for an empty or missing tab. */
  private async display(id: number): Promise<void> {
    const display = ++this.displays;
    this.runs.leaveRepo();
    this.setIn(this.changed, id, false);
    const tab = this.row().tabs.find((tab) => tab.id === id);
    if (tab?.path && !this.located().has(id)) await this.locate(tab);
    const repo = this.located().get(id);
    if (display !== this.displays) return;
    const kept = this.views.get(id) ?? null;
    if (repo && (await this.repos.openPath(repo.root, kept))) {
      this.views.delete(id);
      if (display !== this.displays) return;
      this.runs.enterRepo(repo.root);
      // The kept view shows at once; one quiet full refresh then reads
      // whatever changed while it was hidden, watched or not.
      if (kept) this.sync.refreshAll();
      return;
    }
    if (repo) this.setIn(this.missing, id, true);
    if (display === this.displays) await this.repos.closeRepo();
  }

  /** Locates and watches a tab's repo; a failure marks it missing. */
  private async locate(tab: Tab): Promise<void> {
    if (tab.path === null) return;
    try {
      const repo = await this.commands.watchRepo(tab.path);
      this.located.update((located) => new Map(located).set(tab.id, repo));
      this.setIn(this.missing, tab.id, false);
    } catch {
      this.setIn(this.missing, tab.id, true);
    }
  }

  /** A watcher event or a run's end in a background tab: its changed dot. */
  private markChanged(root: string): void {
    const tab = [...this.located()].find(([, repo]) => repo.root === root)?.[0];
    if (tab !== undefined && tab !== this.row().shown) this.setIn(this.changed, tab, true);
  }

  private forget(id: number): void {
    const located = new Map(this.located());
    located.delete(id);
    this.located.set(located);
    this.setIn(this.missing, id, false);
    this.setIn(this.changed, id, false);
  }

  private setIn(set: WritableSignal<ReadonlySet<number>>, id: number, on: boolean): void {
    if (set().has(id) === on) return;
    const next = new Set(set());
    if (on) next.add(id);
    else next.delete(id);
    set.set(next);
  }
}

/**
 * The repo's name: its main working tree's folder, read from the common git
 * dir (`<main>/.git`), or a bare repo's folder without `.git`.
 */
export function repoName(repo: Repo): string {
  const dir = repo.commonDir.replace(/[\\/]+$/, '');
  const parts = dir.split(/[\\/]/);
  const last = parts.at(-1) ?? dir;
  return last.toLowerCase() === '.git' ? (parts.at(-2) ?? last) : last.replace(/\.git$/i, '');
}

/** Paths as git and Windows write them: slashes either way, any case. */
export function samePath(a: string, b: string): boolean {
  const normal = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return normal(a) === normal(b);
}

/** True when a working tree is a linked worktree, not its repo's main one. */
export function isLinkedWorktree(repo: Repo): boolean {
  return repo.gitDir !== repo.commonDir;
}

/** True when both rows hold the same tabs, in the same order and groups. */
function sameOrder(a: TabRow, b: TabRow): boolean {
  return (
    a.groups.length === b.groups.length &&
    a.tabs.length === b.tabs.length &&
    a.tabs.every((tab, i) => tab.id === b.tabs[i].id && tab.group === b.tabs[i].group)
  );
}

/** The row as app state saves it. */
function toSaved(row: TabRow): SavedTabs {
  return {
    tabs: row.tabs.map(({ path, group }) => ({ path, group })),
    groups: row.groups.map((group) => ({ ...group })),
    shown: Math.max(
      0,
      row.tabs.findIndex((tab) => tab.id === row.shown),
    ),
  };
}
