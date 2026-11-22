import { Service, computed, inject, signal } from '@angular/core';

import { OperationStore } from '../operation/operation-store';
import { lockLine, switcherLabel } from '../operation/operation-text';
import { Commands } from '../commands/commands';
import { NO_CHANGES } from '../refresh/repo-changes';
import { ViewSync } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { fuzzyFilter } from '../runs/fuzzy';
import { RunStore } from '../runs/run-store';
import { moveActive } from './switcher-list';

/**
 * The top bar's branch switcher (spec §18.1, Ctrl+Shift+B): the current branch or
 * "Detached at `a1b2c3d`", and a list of local branches with a fuzzy filter
 * where Enter or a click checks one out with `git switch`.
 */
@Service()
export class BranchSwitcherStore {
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly runs = inject(RunStore);
  private readonly sync = inject(ViewSync);

  readonly isOpen = signal(false);
  readonly query = signal('');
  /** The local branches, A to Z. */
  private readonly branches = signal<string[]>([]);
  /** The branches matching the filter, tighter matches first. */
  readonly items = computed(() => fuzzyFilter(this.query(), this.branches()));
  /** The row Enter checks out. */
  readonly active = signal(0);
  readonly checkingOut = signal(false);
  private readonly operations = inject(OperationStore);
  readonly operation = this.operations.operation;
  readonly checkoutBlocked = computed(
    () => this.checkingOut() || this.runs.active() !== null || this.operation() !== null,
  );
  readonly operationLabel = computed(() => {
    const op = this.operation();
    return op ? switcherLabel(op, this.current()) : null;
  });
  readonly lockReason = computed(() => {
    const op = this.operation();
    return op ? lockLine(op.kind) : null;
  });

  /** The current branch's name; `null` on a detached HEAD. */
  readonly current = computed(() => {
    const head = this.repos.head();
    return head?.kind === 'branch' ? head.name : null;
  });
  readonly detached = computed(() => this.repos.head()?.kind === 'detached');
  /** What the switcher button reads; `null` until HEAD is read. */
  readonly label = computed(() => {
    const operation = this.operationLabel();
    if (operation) return operation.map((segment) => segment.text).join('');
    const head = this.repos.head();
    if (!head) return null;
    return head.kind === 'branch' ? head.name : `Detached at ${head.sha}`;
  });

  /** Closes the refresh hold while the list is open (spec §23.5). */
  private release: (() => void) | null = null;
  /** Bumped on every open and close, so a late branch list is dropped. */
  private generation = 0;

  /** Opens the list, the current branch active. */
  async show(): Promise<void> {
    if (!this.repos.repo()) return;
    const generation = ++this.generation;
    this.branches.set([]);
    this.query.set('');
    this.active.set(0);
    this.isOpen.set(true);
    this.release ??= this.sync.hold();
    let branches: string[] = [];
    try {
      branches = await this.commands.localBranches();
    } catch (message) {
      this.repos.toast.set(String(message));
    }
    if (generation !== this.generation) return;
    this.branches.set(branches);
    this.active.set(Math.max(0, this.items().indexOf(this.current() ?? '')));
  }

  toggle(): Promise<void> {
    if (this.isOpen()) {
      this.close();
      return Promise.resolve();
    }
    return this.show();
  }

  close(): void {
    this.generation++;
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

  /** Enter: checks out the active branch. */
  enter(): Promise<void> {
    const branch = this.items()[this.active()];
    return branch === undefined ? Promise.resolve() : this.checkout(branch);
  }

  /**
   * `git switch <branch>`, an app write: its watcher events are dropped and
   * one refresh of HEAD, the history and the zones follows. A refusal shows
   * git's message as a sticky toast with a Run log entry.
   */
  async checkout(branch: string): Promise<void> {
    if (this.checkoutBlocked()) return;
    this.close();
    if (!this.repos.repo()) return;
    if (branch === this.current()) {
      await this.repos.returnToHead();
      return;
    }
    this.checkingOut.set(true);
    const end = this.sync.suspend();
    const before = this.label();
    try {
      await this.commands.switchBranch(branch);
      await this.repos.returnToHead();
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
