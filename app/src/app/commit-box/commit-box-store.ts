import { Service, computed, inject, signal } from '@angular/core';

import { Commands, PlacedAction } from '../commands/commands';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { ZonesStore } from '../zones/zones-store';
import { CommitText } from './commit-text';

/** The greyed-out reason while the Staged zone is empty (spec §6.5, §17). */
export const NOTHING_STAGED = 'Nothing staged';
export const EMPTY_MESSAGE = 'Write a commit message';

/**
 * The commit box (spec §17): Commit and its greying, and the `commit-box`
 * actions next to it. The text itself lives in `CommitText`.
 */
@Service()
export class CommitBoxStore {
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly runs = inject(RunStore);
  private readonly zones = inject(ZonesStore);
  readonly text = inject(CommitText);

  /** The `commit-box` actions, in place order. */
  readonly actions = signal<PlacedAction[]>([]);
  /** True while a commit is on its way. */
  readonly committing = signal(false);

  private generation = 0;

  /** Files in the Staged zone, as the working-directory row counts them. */
  private readonly staged = computed(() => this.repos.counts()?.staged ?? 0);

  /**
   * Why Commit can't run, or `null`: a run going, a commit going, an empty
   * box or nothing staged (spec §9.2, §17.1).
   */
  readonly commitReason = computed((): string | null => {
    const active = this.runs.active();
    if (active) return `${active.label} is running`;
    if (this.committing()) return 'Committing…';
    if (!this.text.text().trim()) return EMPTY_MESSAGE;
    if (this.staged() === 0) return NOTHING_STAGED;
    return null;
  });

  /** Reads the `commit-box` actions again (config or repo changed). */
  async refreshActions(): Promise<void> {
    const generation = ++this.generation;
    try {
      const actions = await this.commands.commitBoxActions();
      if (generation === this.generation) this.actions.set(actions);
    } catch {
      if (generation === this.generation) this.actions.set([]);
    }
  }

  /** A `commit-box` action's greyed-out reason: every one waits for a staged change (spec §17.2). */
  reason(action: PlacedAction): string | null {
    if (this.runs.active()) return this.runs.reason(action);
    if (this.staged() === 0) return NOTHING_STAGED;
    return action.greyed;
  }

  /**
   * Commit and Ctrl+Enter (spec §17.1): commits the Staged zone with the box
   * text. On success the box clears and the history refreshes, the
   * working-directory row staying selected; on failure the text stays and git's
   * output shows as a sticky toast with a Run log entry (spec §9.3).
   */
  async commit(): Promise<void> {
    const repo = this.repos.repo();
    if (!repo || this.commitReason() !== null) return;
    const message = this.text.text();
    this.committing.set(true);
    try {
      await this.commands.commit(message);
      this.text.clear(repo.root);
    } catch (error) {
      this.runs.reportWriteFailure(
        'Commit',
        'git commit -F <message file>',
        String(error),
        'Nothing was committed; the message is kept.',
      );
    } finally {
      this.committing.set(false);
    }
    if (this.repos.repo() !== repo) return;
    await Promise.all([this.repos.refresh(), this.zones.load()]);
  }
}
