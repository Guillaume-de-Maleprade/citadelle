import { Service, computed, inject, signal } from '@angular/core';

import { RecentRepo } from '../commands/commands';
import { ViewSync } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { fuzzyFilter } from '../runs/fuzzy';
import { OpenWhere, TabStore } from '../tabs/tab-store';
import { moveActive } from './switcher-list';

/**
 * The repo switcher's list (spec §18.2, `docs/spec/tabs.md`): the recent
 * repos that have no tab, with a fuzzy filter, plus Open folder…. A missing
 * repo is greyed with "Missing" and a Remove entry (spec §11). The empty tab
 * holds one that fills it; the Ctrl+O popup one that opens a new tab.
 */
export class RepoPicker {
  readonly query = signal('');
  /** The row Enter opens. */
  readonly active = signal(0);
  /** The recent repos with no tab, matching the filter by path, tighter matches first. */
  readonly items = computed((): RecentRepo[] => {
    const tabbed = new Set(this.tabs.row().tabs.map((tab) => this.tabs.rootOf(tab)));
    const recent = this.repos.recent.list().filter((repo) => !tabbed.has(repo.path));
    const byPath = new Map(recent.map((repo) => [repo.path, repo]));
    return fuzzyFilter(this.query(), [...byPath.keys()]).map((path) => byPath.get(path)!);
  });

  constructor(
    private readonly repos: RepoStore,
    private readonly tabs: TabStore,
    private readonly where: OpenWhere,
    /** Called before a pick opens: the popup closes. */
    private readonly picked: () => void = () => undefined,
  ) {}

  reset(): void {
    this.query.set('');
    this.active.set(0);
  }

  setQuery(query: string): void {
    this.query.set(query);
    this.active.set(0);
  }

  /** Up or Down in the list. */
  move(delta: number): void {
    this.active.set(moveActive(this.active(), delta, this.items().length));
  }

  /** Enter: opens the active repo. */
  enter(): Promise<void> {
    const repo = this.items()[this.active()];
    return repo ? this.choose(repo) : Promise.resolve();
  }

  /** Opens a recent repo; a missing one can't open, only be removed. */
  async choose(repo: RecentRepo): Promise<void> {
    if (repo.missing) return;
    this.picked();
    await this.tabs.open(repo.path, this.where);
  }

  /** A missing repo's Remove entry. */
  remove(path: string): Promise<void> {
    return this.repos.recent.forget(path);
  }

  /** Open folder…: the folder picker (spec §11). */
  async openFolder(): Promise<void> {
    this.picked();
    await this.tabs.openFolder(this.where);
  }
}

/**
 * The Ctrl+O popup over the shown tab: the repo switcher whose pick opens
 * in a new tab (`docs/spec/tabs.md`). The palette's repo picker opens the
 * same way.
 */
@Service()
export class RepoSwitcherStore {
  private readonly repos = inject(RepoStore);
  private readonly sync = inject(ViewSync);
  readonly picker = new RepoPicker(this.repos, inject(TabStore), 'new', () => this.close());

  readonly isOpen = signal(false);

  /** Closes the refresh hold while the list is open (spec §23.5). */
  private release: (() => void) | null = null;

  /** Opens the popup, reading the recent repos again for fresh missing marks. */
  async show(): Promise<void> {
    if (!this.repos.gitChecked() || this.repos.gitProblem()) return;
    this.picker.reset();
    this.isOpen.set(true);
    this.release ??= this.sync.hold();
    await this.repos.recent.load();
  }

  toggle(): Promise<void> {
    if (this.isOpen()) {
      this.close();
      return Promise.resolve();
    }
    return this.show();
  }

  close(): void {
    this.isOpen.set(false);
    this.release?.();
    this.release = null;
  }
}
