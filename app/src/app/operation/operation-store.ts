import { DestroyRef, Service, computed, effect, inject, signal, untracked } from '@angular/core';

import { Commands, Operation, OperationStep } from '../commands/commands';
import { CommitText } from '../commit-box/commit-text';
import { TwoClick } from '../confirm/two-click';
import { touchesZones } from '../refresh/repo-changes';
import { RepoViews } from '../refresh/repo-views';
import { ViewSync, deepEqual, traced } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { ZonesStore } from '../zones/zones-store';
import { continueTooltip, stepLabel } from './operation-text';

/**
 * An operation in progress (spec §24): what it is, read again on every
 * operation, index, ref or working-tree change; the banner's Continue,
 * Abort and Skip as runs; and the commit box pre-fill from `MERGE_MSG`.
 */
@Service()
export class OperationStore {
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly runs = inject(RunStore);
  private readonly zones = inject(ZonesStore);
  private readonly text = inject(CommitText);
  private readonly sync = inject(ViewSync);

  /** The operation in progress; `null` when none (or not read yet). */
  readonly operation = traced('operation', signal<Operation | null>(null, { equal: deepEqual }));

  /** Files left in the Conflicted group. */
  readonly conflicted = computed(() => this.zones.changes()?.conflicted.length ?? 0);

  /** Why no banner button can run now: another run going (spec §9.2). */
  readonly stepReason = computed((): string | null => {
    const active = this.runs.active();
    return active ? `${active.label} is running` : null;
  });

  /** Why Continue is greyed out: a run going, or conflicts left (spec §24.2). */
  readonly continueReason = computed((): string | null => {
    const conflicted = this.conflicted();
    return (
      this.stepReason() ??
      (!this.zones.changes()
        ? 'Reading conflicted files'
        : conflicted > 0
          ? continueTooltip(conflicted)
          : null)
    );
  });

  /** Bumped on every read or repo switch, so older answers cannot replace newer state. */
  private generation = 0;
  private readonly abortConfirm = new TwoClick();
  private readonly skipConfirm = new TwoClick();
  readonly armed = computed(() =>
    this.abortConfirm.armed() ? 'abort' : this.skipConfirm.armed() ? 'skip' : null,
  );

  /** Banner and palette use the same two-click confirmation (spec section 24.2). */
  async request(step: OperationStep): Promise<void> {
    const op = this.operation();
    if (!op || this.stepReason() || (step === 'skip' && !op.canSkip)) return;
    if (step === 'continue') {
      this.disarm();
      await this.run(step);
    } else {
      const confirm = step === 'abort' ? this.abortConfirm : this.skipConfirm;
      const other = step === 'abort' ? this.skipConfirm : this.abortConfirm;
      other.disarm();
      if (confirm.click()) await this.run(step);
    }
  }

  disarm(): void {
    this.abortConfirm.disarm();
    this.skipConfirm.disarm();
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => this.disarm());
    effect(() => {
      if (this.runs.active()) untracked(() => this.disarm());
    });
    // The banner follows the markers; the index and the working tree change
    // the conflicts, and an operation ending moves a ref (spec §23.3).
    this.sync.addView((changes) => (touchesZones(changes) ? this.read() : undefined));
    // A tab shown again gets its banner back at once (`docs/spec/tabs.md`).
    inject(RepoViews).register<Operation | null>('operation', {
      save: () => this.operation(),
      restore: (kept) => {
        this.generation++;
        this.disarm();
        this.operation.set(kept);
      },
      reset: (root) => {
        this.generation++;
        this.disarm();
        this.operation.set(null);
        if (root !== null)
          void this.read().catch((message) => this.repos.toast.set(String(message)));
      },
    });
  }

  /**
   * Continue, Abort or Skip (spec §24.3), as a run. Continue commits the
   * staged changes with the commit box text when a commit is pending.
   */
  private async run(step: OperationStep): Promise<void> {
    const op = this.operation();
    if (!op) return;
    const reason = step === 'continue' ? this.continueReason() : this.stepReason();
    if (reason !== null || (step === 'skip' && !op.canSkip)) return;
    const message = this.text.text();
    await this.runs.runBuiltIn(`operation.${step}`, stepLabel(op.kind, step), (runId) =>
      this.commands.startOperationRun(runId, step, message),
    );
  }

  /** Reads the operation again; the box follows its message. Rejects when the read fails. */
  private async read(): Promise<void> {
    const repo = this.repos.repo();
    if (!repo) return;
    const generation = ++this.generation;
    const op = await this.commands.operation();
    if (generation !== this.generation) return;
    const previous = this.operation();
    if (
      previous?.kind !== op?.kind ||
      previous?.commit !== op?.commit ||
      previous?.step?.current !== op?.step?.current ||
      previous?.message !== op?.message
    )
      this.disarm();
    this.operation.set(op);
    this.text.prefill(repo.root, op?.message ?? null);
  }
}
