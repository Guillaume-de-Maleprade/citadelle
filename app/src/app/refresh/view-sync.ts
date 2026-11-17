import { Service, inject, signal } from '@angular/core';

import { Commands } from '../commands/commands';
import { RefreshScheduler } from './refresh-scheduler';
import { EVERYTHING, RepoChanges } from './repo-changes';

/**
 * A view that reloads itself from disk for the changes it cares about
 * (spec §23.3); rejects with the message when a read fails.
 */
export type ViewRefresh = (changes: RepoChanges) => Promise<void> | void;

/**
 * Keeps the window in step with the open repo (spec §23): watcher batches,
 * F5 and window focus go through the `RefreshScheduler` to the registered
 * views. Stores register their view, and wrap their runs, writes and
 * gestures in `suspend` and `hold`.
 */
@Service()
export class ViewSync {
  private readonly commands = inject(Commands);
  private readonly scheduler = inject(RefreshScheduler);
  private readonly views: ViewRefresh[] = [];
  /** The open repo's root; batches from any other repo are dropped. */
  private root: string | null = null;

  /** Set after `STUCK_AFTER` failed refreshes in a row; a sticky toast. */
  readonly problem = signal<string | null>(null);

  constructor() {
    this.scheduler.connect(
      (changes) => this.apply(changes),
      (error) => this.problem.set(`The view could not be refreshed: ${String(error)}`),
    );
  }

  /** Starts following the repo watcher. */
  async start(): Promise<void> {
    await this.commands.onRepoChanged(({ root, changes }) => {
      if (root === this.root) this.scheduler.notify(changes);
    });
  }

  /** The window switched to the repo at `root` (or closed it). */
  follow(root: string | null): void {
    this.root = root;
    this.problem.set(null);
  }

  addView(view: ViewRefresh): void {
    this.views.push(view);
  }

  /** F5, the palette's Refresh or window focus: a full refresh (spec §23.6). */
  refreshAll(): void {
    this.scheduler.refreshNow(EVERYTHING);
  }

  /** See `RefreshScheduler.hold`. */
  hold(): () => void {
    return this.scheduler.hold();
  }

  /** See `RefreshScheduler.suspend`. */
  suspend(): (affected: RepoChanges | null) => void {
    return this.scheduler.suspend();
  }

  dismissProblem(): void {
    this.problem.set(null);
  }

  private async apply(changes: RepoChanges): Promise<void> {
    if (this.root === null) return;
    await Promise.all(this.views.map((view) => view(changes)));
    this.problem.set(null);
  }
}
