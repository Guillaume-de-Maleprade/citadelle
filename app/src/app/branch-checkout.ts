import { Service, computed, inject, signal } from '@angular/core';

import { Commands } from './commands/commands';
import { OperationStore } from './operation/operation-store';
import { lockLine } from './operation/operation-text';
import { NO_CHANGES } from './refresh/repo-changes';
import { ViewSync } from './refresh/view-sync';
import { RepoStore } from './repo-store';
import { RunStore } from './runs/run-store';

/**
 * Checking out a local branch with `git switch` (spec §18.1), from the
 * palette's branch picker or the branch tree. Locked while an action runs, a
 * checkout is in progress or a merge, rebase, … is under way (spec §24.2).
 */
@Service()
export class BranchCheckout {
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly runs = inject(RunStore);
  private readonly sync = inject(ViewSync);
  private readonly operation = inject(OperationStore).operation;

  private readonly checkingOut = signal(false);
  readonly blocked = computed(
    () => this.checkingOut() || this.runs.active() !== null || this.operation() !== null,
  );
  /** The gold line over the branch picker during an operation; `null` otherwise. */
  readonly lockReason = computed(() => {
    const op = this.operation();
    return op ? lockLine(op.kind) : null;
  });
  /** Why a checkout cannot start now; `null` when it can. */
  readonly busyReason = computed(() => {
    if (this.lockReason()) return this.lockReason();
    if (!this.blocked()) return null;
    const active = this.runs.active();
    return active ? `${active.label} is running` : 'Switching branch…';
  });
  /** The current branch's name; `null` on a detached HEAD. */
  readonly current = computed(() => {
    const head = this.repos.head();
    return head?.kind === 'branch' ? head.name : null;
  });

  /**
   * `git switch <branch>`, an app write: its watcher events are dropped and
   * one refresh of HEAD, the history and the zones follows. A refusal shows
   * git's message as a sticky toast with a Run log entry.
   */
  async checkout(branch: string): Promise<void> {
    if (this.blocked() || !this.repos.repo()) return;
    if (branch === this.current()) {
      await this.repos.showDefaultScope();
      return;
    }
    const head = this.repos.head();
    const before = head?.kind === 'branch' ? head.name : head ? `Detached at ${head.sha}` : null;
    this.checkingOut.set(true);
    const end = this.sync.suspend();
    try {
      await this.commands.switchBranch(branch);
      await this.repos.showDefaultScope();
    } catch (message) {
      this.runs.reportWriteFailure(
        'Switch branch',
        `git switch ${branch}`,
        String(message),
        `Still on ${before ?? 'the same branch'}.`,
      );
    }
    this.checkingOut.set(false);
    end({ ...NO_CHANGES, refs: true, index: true, workingTree: true });
  }
}
