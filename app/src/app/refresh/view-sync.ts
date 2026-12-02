import { Service, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';

import { Commands } from '../commands/commands';
import { RefreshScheduler } from './refresh-scheduler';
import { RefreshTrace, changeKinds } from './refresh-trace';
import { EVERYTHING, RepoChanges } from './repo-changes';

/** Stores declare their traced signals with it; they all import `ViewSync` already. */
export { deepEqual } from './deep-equal';
export { traced } from './refresh-trace';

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
  private readonly trace = inject(RefreshTrace);
  private readonly views: ViewRefresh[] = [];
  /** The open repo's root; batches from any other repo go to `elsewhere`. */
  private root: string | null = null;
  /** The root of a background tab's repo that changed (`docs/spec/tabs.md`). */
  readonly elsewhere = new Subject<string>();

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
    await this.trace.start();
    await this.commands.onRepoChanged(({ root, changes }) => {
      const shown = root === this.root;
      this.trace.log(
        `batch ${changeKinds(changes)} for ${shown ? 'the shown' : 'a background'} tab`,
      );
      if (shown) this.scheduler.notify(changes);
      else this.elsewhere.next(root);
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

  /**
   * The window got focus (spec §23.6): a full refresh, skipped when the
   * repo's fingerprint is the baseline its last refresh took (#167). The
   * watcher covered the time away.
   */
  async focused(): Promise<void> {
    const root = this.root;
    if (root === null) return;
    const unchanged = await this.commands.repoUnchanged().catch(() => false);
    if (root !== this.root) return;
    if (unchanged) {
      this.trace.log('focus: fingerprint unchanged, no refresh');
      return;
    }
    this.refreshAll();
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
    this.trace.log(`refresh: ${changeKinds(changes)}`);
    // Before the reads, so a change landing during them still moves the
    // fingerprint off the baseline. A failure leaves the watcher ungated.
    await this.commands.repoRefreshing().catch(() => undefined);
    await Promise.all(this.views.map((view) => view(changes)));
    this.problem.set(null);
  }
}
