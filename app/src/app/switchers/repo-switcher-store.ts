import { Service, computed, inject, signal } from '@angular/core';

import { RecentRepo } from '../commands/commands';
import { ViewSync } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { fuzzyFilter } from '../runs/fuzzy';
import { moveActive } from './switcher-list';

/**
 * The title bar's repo switcher (spec §18.2, Ctrl+O): the recent repos with a
 * fuzzy filter, plus Open folder…. A missing repo is greyed with "Missing"
 * and a Remove entry (spec §11).
 */
@Service()
export class RepoSwitcherStore {
  private readonly repos = inject(RepoStore);
  private readonly sync = inject(ViewSync);

  readonly isOpen = signal(false);
  readonly query = signal('');
  /** The recent repos matching the filter by path, tighter matches first. */
  readonly items = computed((): RecentRepo[] => {
    const recent = this.repos.recent();
    const byPath = new Map(recent.map((repo) => [repo.path, repo]));
    return fuzzyFilter(this.query(), [...byPath.keys()]).map((path) => byPath.get(path)!);
  });
  /** The row Enter opens. */
  readonly active = signal(0);

  /** Closes the refresh hold while the list is open (spec §23.5). */
  private release: (() => void) | null = null;

  /** Opens the list, reading the recent repos again for fresh missing marks. */
  async show(): Promise<void> {
    if (!this.repos.gitChecked() || this.repos.gitProblem()) return;
    this.query.set('');
    this.active.set(0);
    this.isOpen.set(true);
    this.release ??= this.sync.hold();
    await this.repos.loadRecent();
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

  /** Switches to a recent repo; a missing one can't open, only be removed. */
  async choose(repo: RecentRepo): Promise<void> {
    if (repo.missing) return;
    this.close();
    if (repo.path === this.repos.repo()?.root) return;
    await this.repos.openPath(repo.path);
  }

  /** A missing repo's Remove entry. */
  remove(path: string): Promise<void> {
    return this.repos.forgetRepo(path);
  }

  /** Open folder…: the folder picker (spec §11). */
  async openFolder(): Promise<void> {
    this.close();
    await this.repos.openFolder();
  }
}
