import { Service } from '@angular/core';

import { RepoChanges, mergeChanges } from './repo-changes';

/** A burst becomes one refresh after this much quiet (spec §23.2). */
export const QUIET_MS = 300;
/** A steady stream still refreshes about this often (spec §23.2). */
export const STREAM_CAP_MS = 2000;
/** Failed refreshes in a row before the sticky toast (spec §23.6). */
export const STUCK_AFTER = 3;

/** Reads the views the changes touch; rejects when a read fails. */
export type ApplyRefresh = (changes: RepoChanges) => Promise<void>;

/**
 * When the window refreshes (spec §23.2, §23.5, §23.6): watcher batches are
 * debounced, refreshes wait for holds (menus, dialogs, drags), runs and app
 * writes drop the events they cause, and at most one refresh waits behind a
 * running one. What a refresh reads is the `ApplyRefresh` given to `connect`.
 */
@Service()
export class RefreshScheduler {
  private apply: ApplyRefresh | null = null;
  private onStuck: (error: unknown) => void = () => {};

  /** Changes waiting for the debounce. */
  private pending: RepoChanges | null = null;
  private quietTimer: ReturnType<typeof setTimeout> | null = null;
  private capTimer: ReturnType<typeof setTimeout> | null = null;

  private holds = 0;
  /** Changes ready to apply, waiting for the last hold to close. */
  private held: RepoChanges | null = null;

  private suspensions = 0;
  /** Changes debounced before a run or write, kept for its end refresh. */
  private deferred: RepoChanges | null = null;

  private running = false;
  /** The one refresh waiting behind the running one. */
  private queued: RepoChanges | null = null;

  private failures = 0;

  /** Sets what a refresh reads, and what to do with the error after `STUCK_AFTER` failures. */
  connect(apply: ApplyRefresh, onStuck: (error: unknown) => void): void {
    this.apply = apply;
    this.onStuck = onStuck;
  }

  /** A watcher batch: debounced; dropped during a run or app write. */
  notify(changes: RepoChanges): void {
    if (this.suspensions > 0) return;
    this.pending = mergeChanges(this.pending, changes);
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.quietTimer = setTimeout(() => this.fire(), QUIET_MS);
    this.capTimer ??= setTimeout(() => this.fire(), STREAM_CAP_MS);
  }

  /** Refreshes without the debounce (F5, focus, a run's end), unless held. */
  refreshNow(changes: RepoChanges): void {
    const all = mergeChanges(this.pending, changes);
    this.pending = null;
    this.clearTimers();
    this.dispatch(all);
  }

  /**
   * A menu, dialog or gutter drag opened (spec §23.5); call the result when
   * it closes. Refreshes wait until every hold closed.
   */
  hold(): () => void {
    this.holds++;
    let open = true;
    return () => {
      if (!open) return;
      open = false;
      this.holds--;
      if (this.holds === 0 && this.held) {
        const held = this.held;
        this.held = null;
        this.dispatch(held);
      }
    };
  }

  /**
   * A run or app write started (spec §23.5): watcher events are dropped until
   * it ends. Call the result at its end with the views it affected, or `null`
   * when it changed nothing; that one explicit refresh runs at once.
   */
  suspend(): (affected: RepoChanges | null) => void {
    this.suspensions++;
    let open = true;
    return (affected) => {
      if (!open) return;
      open = false;
      this.suspensions--;
      let changes = affected;
      if (this.suspensions === 0 && this.deferred) {
        changes = mergeChanges(this.deferred, changes ?? this.deferred);
        this.deferred = null;
      }
      if (changes) this.refreshNow(changes);
    };
  }

  private fire(): void {
    this.clearTimers();
    const changes = this.pending;
    this.pending = null;
    if (!changes) return;
    if (this.suspensions > 0) {
      this.deferred = mergeChanges(this.deferred, changes);
      return;
    }
    this.dispatch(changes);
  }

  private dispatch(changes: RepoChanges): void {
    if (this.holds > 0) {
      this.held = mergeChanges(this.held, changes);
    } else if (this.running) {
      this.queued = mergeChanges(this.queued, changes);
    } else {
      void this.run(changes);
    }
  }

  private async run(changes: RepoChanges): Promise<void> {
    if (!this.apply) return;
    this.running = true;
    let failed = false;
    let error: unknown = null;
    try {
      await this.apply(changes);
    } catch (thrown) {
      failed = true;
      error = thrown;
    }
    this.running = false;
    if (failed) {
      this.failures++;
      if (this.failures >= STUCK_AFTER) {
        // Reported once; the next change, F5 or focus tries again.
        this.failures = 0;
        this.onStuck(error);
        this.pending = mergeChanges(this.pending, changes);
      } else {
        // A held lock: try again on the next debounce.
        this.notify(changes);
      }
    } else {
      this.failures = 0;
    }
    const queued = this.queued;
    this.queued = null;
    if (queued) this.dispatch(queued);
  }

  private clearTimers(): void {
    if (this.quietTimer) clearTimeout(this.quietTimer);
    if (this.capTimer) clearTimeout(this.capTimer);
    this.quietTimer = null;
    this.capTimer = null;
  }
}
