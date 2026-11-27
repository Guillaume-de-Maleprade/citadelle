import { DestroyRef, Service, computed, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';

import {
  Commands,
  InputValues,
  OutputLine,
  LaunchPlace,
  PlacedAction,
  RunEnded,
  RunOutcome,
  RunStarted,
  Selection,
  SignInHint,
} from '../commands/commands';
import { CommitText } from '../commit-box/commit-text';
import { WORKING_DIR, click } from '../history-list/history-selection';
import { EVERYTHING, RepoChanges } from '../refresh/repo-changes';
import { ViewSync } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { CurrentSelection } from '../current-selection';
import { ARMED_MS, TwoClick } from '../confirm/two-click';
import type { DraftRun } from './action-starter';

/** The Run log keeps the last 50 runs (spec §9.4). */
export const RUN_LOG_SIZE = 50;
/** Each run keeps its last 10,000 lines (spec §9.4). */
export const RUN_LINES = 10_000;
/** At most 3 toasts show (spec §9.3). */
export const TOASTS_SHOWN = 3;
/** A success toast stays about 3 s (spec §9.3). */
export const SUCCESS_TOAST_MS = 3000;
/** Cancel stays armed ("Click again to stop") for 3 s (spec §9.2). */
export const CANCEL_ARMED_MS = ARMED_MS;

/** One run in the Run log, newest first. */
export interface RunLogEntry {
  runId: number;
  label: string;
  /** The resolved command; empty until the backend answers. */
  command: string;
  repo: string;
  startedAt: number;
  lines: OutputLine[];
  /** Lines dropped from the front past `RUN_LINES`. */
  dropped: number;
  /** Set once it ended. */
  end: RunEnd | null;
}

export interface RunEnd {
  outcome: RunOutcome | { kind: 'notStarted'; message: string };
  durationMs: number;
  hint: SignInHint | null;
}

export type Toast =
  | { id: number; kind: 'success'; text: string }
  | {
      id: number;
      kind: 'failure';
      runId: number;
      title: string;
      detail: string;
      stderrTail: string[];
      hint: SignInHint | null;
      /** The command, for an SSH hint's Copy command. */
      command: string;
    }
  | { id: number; kind: 'lock'; runId: number; text: string };

/** A run going (spec §9.2): one at a time per tab (`docs/spec/tabs.md`). */
export interface ActiveRun {
  runId: number;
  /** The action's id, so its own button can show the spinner (spec §17.3). */
  actionId: string;
  label: string;
  startedAt: number;
}

/** Where a run starts from: its place, the selection it fills from, its input values. */
export interface Launch {
  place: LaunchPlace;
  selection: Selection;
  values: InputValues;
  /** The action editor's Test: run its fields, report the run id. */
  test?: DraftRun | null;
}

/** A selection of commits (oldest first) as the backend takes it. */
export function selectionOf(shas: readonly string[]): Selection {
  return shas.length === 0 ? { kind: 'nothing' } : { kind: 'commits', shas: [...shas] };
}

/** The greyed-out reason shown for `action`, or `null` when it can run (spec §6.5). */
export function greyedReason(action: PlacedAction, active: ActiveRun | null): string | null {
  if (active) return `${active.label} is running`;
  return action.greyed;
}

/**
 * An action's tooltip (spec §6.7): its description, then "Runs" with the
 * resolved command, then its shortcut, then the greyed-out reason.
 */
export function tooltip(action: PlacedAction, reason: string | null): string {
  const parts: string[] = [];
  if (action.description) parts.push(action.description);
  if (action.resolved) parts.push(`Runs: ${action.resolved}`);
  if (action.shortcut) parts.push(`Shortcut: ${action.shortcut}`);
  if (reason) parts.push(reason);
  return parts.join('\n');
}

/**
 * The tooltip of an action's button (spec §6.7, §20): the label first when
 * the button hides it (`icon-only`), then the usual tooltip.
 */
export function buttonTooltip(action: PlacedAction, reason: string | null): string {
  const tip = tooltip(action, reason);
  if (action.layout !== 'icon-only') return tip;
  return tip ? `${action.label}\n${tip}` : action.label;
}

/** "exit code 1", "timed out after 30 s", "cancelled". */
export function outcomeText(outcome: RunEnd['outcome']): string {
  switch (outcome.kind) {
    case 'exited':
      return `exit code ${outcome.code}`;
    case 'timedOut':
      return `timed out after ${outcome.seconds} s`;
    case 'cancelled':
      return 'cancelled';
    case 'notStarted':
      return 'not started';
  }
}

/**
 * Runs in the window (spec §9): the toolbar actions, the run going in each
 * tab with the shown one's two-step Cancel, the toasts, and the one Run log
 * (memory only).
 */
@Service()
export class RunStore {
  private readonly currentSelection = inject(CurrentSelection);
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly commitText = inject(CommitText);
  private readonly sync = inject(ViewSync);

  /** The toolbar actions for the current selection, in place order. */
  readonly toolbar = signal<PlacedAction[]>([]);
  /** The run going in each tab's repo, by root (`''` with no repo open). */
  readonly running = signal<ReadonlyMap<string, ActiveRun>>(new Map());
  /** The shown tab's run going: the one the toolbar indicator shows. */
  readonly active = computed(() => this.running().get(this.repos.repo()?.root ?? '') ?? null);
  /** The repo root of every run that ended, for its tab's changed mark. */
  readonly runEnded = new Subject<string>();
  /** Accepted action starts, including after an input/confirm dialog. */
  readonly actionStarted = new Subject<{ id: string; place: LaunchPlace }>();
  /** True between Cancel's first and second click. */
  private readonly cancelConfirm = new TwoClick();
  readonly cancelArmed = this.cancelConfirm.armed.asReadonly();
  readonly log = signal<RunLogEntry[]>([]);
  readonly toasts = signal<Toast[]>([]);
  readonly logOpen = signal(false);
  /** The run the Run log shows. */
  readonly shownRunId = signal<number | null>(null);
  readonly shownRun = computed(() => {
    const id = this.shownRunId();
    return this.log().find((entry) => entry.runId === id) ?? this.log()[0] ?? null;
  });

  private nextRunId = 1;
  private nextToastId = 1;
  /** Ends the refresh suspension of each run going, by run id (spec §23.5). */
  private readonly suspended = new Map<number, (affected: RepoChanges | null) => void>();
  /** Bumped by every toolbar refresh, so a late answer is dropped. */
  private toolbarGeneration = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.disarmCancel());
  }

  /** Starts following run output and ends. */
  async start(): Promise<void> {
    await this.commands.onRunOutput((output) => this.append(output.runId, output.lines));
    await this.commands.onRunEnded((ended) => this.ended(ended));
  }

  /** Reads the toolbar actions again for the current selection. */
  async refreshToolbar(): Promise<void> {
    const generation = ++this.toolbarGeneration;
    try {
      const actions = await this.commands.placeActions('toolbar', this.currentSelection.snapshot());
      if (generation === this.toolbarGeneration) this.toolbar.set(actions);
    } catch {
      if (generation === this.toolbarGeneration) this.toolbar.set([]);
    }
  }

  reason(action: PlacedAction): string | null {
    return greyedReason(action, this.active());
  }

  /**
   * Starts a run of `action`, unless it is greyed out (spec §9.1): from the
   * toolbar on the current selection unless `launch` says otherwise.
   * `command` is the one a dialog showed, for the Run log until the backend
   * answers. Asking for inputs or a confirmation first is `ActionStarter`'s.
   */
  async run(action: PlacedAction, launch?: Launch, command?: string): Promise<void> {
    if (this.reason(action) !== null) return;
    const { place, selection, values, test } = launch ?? {
      place: 'toolbar',
      selection: this.currentSelection.snapshot(),
      values: {},
      test: null,
    };
    const shown = command ?? action.resolved ?? '';
    await this.launch(
      action.id,
      action.label,
      shown,
      (runId) => {
        test?.onRun(runId);
        if (action.output === 'message') {
          this.commitText.started(runId, action.label);
          if (!this.repos.selection().rows.has(WORKING_DIR))
            void this.repos.select(click(WORKING_DIR));
        }
      },
      async (runId) => {
        const started = await this.commands.startRun(runId, place, action.id, selection, values, {
          draft: test?.draft ?? null,
          expectedCommand: shown,
          confirmed: command !== undefined,
          expectedFingerprint: action.fingerprint,
        });
        this.actionStarted.next({ id: action.id, place });
        return started;
      },
    );
  }

  /** UI operation steps obey the same run, toast and refresh rules as actions. */
  async runBuiltIn(
    id: string,
    label: string,
    start: (runId: number) => Promise<RunStarted>,
  ): Promise<void> {
    if (this.active()) return;
    await this.launch(id, label, '', () => undefined, start);
  }

  notify(text: string): void {
    this.addToast({ kind: 'success', text });
  }

  private async launch(
    id: string,
    label: string,
    shown: string,
    began: (runId: number) => void,
    start: (runId: number) => Promise<RunStarted>,
  ): Promise<void> {
    const runId = this.nextRunId++;
    const startedAt = Date.now();
    const repo = this.repos.repo()?.root ?? '';
    this.running.update((running) =>
      new Map(running).set(repo, { runId, actionId: id, label, startedAt }),
    );
    began(runId);
    // Its watcher events are dropped; its end refreshes everything once.
    this.suspended.set(runId, this.sync.suspend());
    this.addEntry({
      runId,
      label,
      command: shown,
      repo,
      startedAt,
      lines: [],
      dropped: 0,
      end: null,
    });
    try {
      const started = await start(runId);
      this.updateEntry(runId, (entry) => ({
        ...entry,
        command: started.command,
        repo: started.repo,
      }));
    } catch (message) {
      // It never ran: nothing to refresh.
      this.endSuspension(runId, null);
      this.finish(runId);
      this.commitText.ended(runId, null, null);
      const end: RunEnd = {
        outcome: { kind: 'notStarted', message: String(message) },
        durationMs: 0,
        hint: null,
      };
      this.updateEntry(runId, (entry) => ({ ...entry, end }));
      this.addToast({
        kind: 'failure',
        runId,
        title: `${label} failed`,
        detail: String(message),
        stderrTail: [],
        hint: null,
        command: shown,
      });
    }
  }

  /** Cancel on the run indicator: the first click arms it, the second kills the run (spec §9.2). */
  cancel(): void {
    if (!this.active()) return;
    if (this.cancelConfirm.click()) void this.commands.cancelRun(this.repos.repo()?.root ?? '');
  }

  /** The run going in the repo at `root`, if any. */
  runningIn(root: string): ActiveRun | null {
    return this.running().get(root) ?? null;
  }

  /** Kills the run going in the repo at `root` at once: its tab is closing. */
  stopIn(root: string): Promise<void> {
    return this.commands.cancelRun(root);
  }

  /**
   * The shown tab is about to change: its run's refresh suspension ends
   * without a refresh, since the next tab reads everything anyway; its end
   * only marks its tab as changed.
   */
  leaveRepo(): void {
    for (const runId of [...this.suspended.keys()]) this.endSuspension(runId, null);
    this.disarmCancel();
  }

  /** The tab of the repo at `root` is shown: a run going there suspends refreshes again. */
  enterRepo(root: string): void {
    const run = this.runningIn(root);
    if (run && !this.suspended.has(run.runId)) this.suspended.set(run.runId, this.sync.suspend());
  }

  disarmCancel(): void {
    this.cancelConfirm.disarm();
  }

  /** Opens the Run log on `runId`, or on the newest run. */
  openLog(runId: number | null = null): void {
    this.shownRunId.set(runId);
    this.logOpen.set(true);
  }

  closeLog(): void {
    this.logOpen.set(false);
  }

  dismiss(toastId: number): void {
    this.toasts.update((toasts) => toasts.filter((toast) => toast.id !== toastId));
  }

  /** Remove lock (spec §9.2): deletes the leftover `index.lock`. */
  async removeLock(toastId: number): Promise<void> {
    const toast = this.toasts().find((t) => t.id === toastId);
    try {
      await this.commands.removeIndexLock();
      this.dismiss(toastId);
      this.sync.refreshAll();
    } catch (message) {
      this.dismiss(toastId);
      this.addToast({
        kind: 'failure',
        runId: toast && toast.kind !== 'success' ? toast.runId : 0,
        title: 'Lock not removed',
        detail: String(message),
        stderrTail: [],
        hint: null,
        command: '',
      });
    }
  }

  /**
   * An app write git refused (spec §16.5, §9.3: a stage, unstage or commit): git's output
   * goes to the Run log, under a sticky failure toast.
   */
  reportWriteFailure(
    label: string,
    command: string,
    message: string,
    detail = 'Nothing changed; the zones were reloaded from disk.',
  ): void {
    const runId = this.nextRunId++;
    const lines = message
      .split(/\r?\n/)
      .filter((text) => text.length > 0)
      .map((text): OutputLine => ({ stream: 'stderr', text }));
    const reloaded = detail;
    this.addEntry({
      runId,
      label,
      command,
      repo: this.repos.repo()?.root ?? '',
      startedAt: Date.now(),
      lines,
      dropped: 0,
      end: { outcome: { kind: 'notStarted', message: reloaded }, durationMs: 0, hint: null },
    });
    this.addToast({
      kind: 'failure',
      runId,
      title: `${label} failed`,
      detail: reloaded,
      stderrTail: lines.slice(-3).map((line) => line.text),
      hint: null,
      command,
    });
  }

  copyCommand(command: string): Promise<void> {
    return this.commands.copyText(command);
  }

  private ended(ended: RunEnded): void {
    const entry = this.log().find((e) => e.runId === ended.runId);
    if (!entry) return;
    const end: RunEnd = { outcome: ended.outcome, durationMs: ended.durationMs, hint: ended.hint };
    this.updateEntry(ended.runId, (e) => ({ ...e, end }));
    this.finish(ended.runId);
    const outcome = ended.outcome;
    const fill = this.commitText.ended(ended.runId, outcome, ended.message);
    if (fill === 'replaced') {
      // The new box text is the feedback: no success toast (spec §17.3).
    } else if (fill === 'noText') {
      this.addToast({
        kind: 'failure',
        runId: ended.runId,
        title: `${entry.label} returned no text`,
        detail: 'the commit box is unchanged',
        stderrTail: ended.stderrTail,
        hint: null,
        command: entry.command,
      });
    } else if (outcome.kind === 'exited' && outcome.code === 0) {
      this.addToast({ kind: 'success', text: `${entry.label} done` });
    } else if (outcome.kind === 'cancelled') {
      this.addToast({ kind: 'success', text: `${entry.label} cancelled` });
    } else {
      this.addToast({
        kind: 'failure',
        runId: ended.runId,
        title: `${entry.label} failed`,
        detail: outcomeText(outcome),
        stderrTail: ended.stderrTail,
        hint: ended.hint,
        command: entry.command,
      });
    }
    if (ended.indexLockLeft) {
      const text =
        'index.lock was left behind by the cancelled run. Git refuses to change the index while it is there.';
      this.addToast({ kind: 'lock', runId: ended.runId, text });
      this.append(ended.runId, [{ stream: 'stderr', text }]);
    }
    // The app refreshes after every run (spec §9.3, §23.5); a background
    // tab's run only marks its tab as changed.
    this.endSuspension(ended.runId, EVERYTHING);
    this.runEnded.next(entry.repo);
    void this.refreshToolbar();
  }

  private endSuspension(runId: number, affected: RepoChanges | null): void {
    this.suspended.get(runId)?.(affected);
    this.suspended.delete(runId);
  }

  private finish(runId: number): void {
    const running = [...this.running()];
    const left = running.filter(([, run]) => run.runId !== runId);
    if (left.length === running.length) return;
    if (this.active()?.runId === runId) this.disarmCancel();
    this.running.set(new Map(left));
  }

  private append(runId: number, lines: OutputLine[]): void {
    this.updateEntry(runId, (entry) => {
      const all = [...entry.lines, ...lines];
      const over = Math.max(0, all.length - RUN_LINES);
      return { ...entry, lines: over ? all.slice(over) : all, dropped: entry.dropped + over };
    });
  }

  private addEntry(entry: RunLogEntry): void {
    this.log.update((log) => [entry, ...log].slice(0, RUN_LOG_SIZE));
  }

  private updateEntry(runId: number, change: (entry: RunLogEntry) => RunLogEntry): void {
    this.log.update((log) => log.map((entry) => (entry.runId === runId ? change(entry) : entry)));
  }

  /** Adds a toast; past 3, the oldest success goes first, so failures stay (spec §9.3). */
  private addToast(toast: DistributiveOmit<Toast, 'id'>): void {
    const id = this.nextToastId++;
    const toasts = [...this.toasts(), { ...toast, id } as Toast];
    while (toasts.length > TOASTS_SHOWN) {
      const success = toasts.findIndex((t) => t.kind === 'success');
      toasts.splice(success === -1 ? 0 : success, 1);
    }
    this.toasts.set(toasts);
    if (toast.kind === 'success') setTimeout(() => this.dismiss(id), SUCCESS_TOAST_MS);
  }
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
