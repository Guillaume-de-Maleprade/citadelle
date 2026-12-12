import { Service, inject, signal } from '@angular/core';

import {
  TestDraft,
  Commands,
  Input,
  InputValues,
  LaunchPlace,
  PlacedAction,
  Selection,
} from '../commands/commands';
import { RunStore } from './run-store';

/** The dialog asked before a run (spec §6.4, §9.1). */
export interface StartDialog {
  /** `inputs`: the input dialog; `confirm`: the confirm dialog. */
  kind: 'inputs' | 'confirm';
  /** The action's label. */
  title: string;
  /** The confirm message; `null` for `confirm = true` and for the input dialog. */
  message: string | null;
  inputs: Input[];
  values: InputValues;
  /** The fully resolved command for the values; `null` while it can't resolve. */
  command: string | null;
  /** Why the command can't resolve. */
  reason: string | null;
  /** The local branches, for `branch` inputs. */
  branches: string[];
  /** The action was last changed by an agent: this run reviews it (spec §32.2). */
  unreviewed: boolean;
}

/** A run of the action editor's fields rather than a saved action (its Test, spec §33.2). */
export interface DraftRun {
  draft: TestDraft;
  /** Called with the run's id once it is in the Run log. */
  onRun: (runId: number) => void;
}

/** What `ActionStarter.request` may add to a click. */
export interface RequestOptions {
  /** The action editor's Test. */
  test?: DraftRun | null;
  /** Start values over the inputs' own (a folder's `feat/` for New branch). */
  values?: InputValues;
}

interface Pending {
  place: LaunchPlace;
  action: PlacedAction;
  selection: Selection;
  test: DraftRun | null;
}

/** Each input's starting value: its default, else empty, a choice's first option, unticked. */
export function initialValues(inputs: readonly Input[]): InputValues {
  const values: InputValues = {};
  for (const input of inputs) {
    switch (input.type) {
      case 'checkbox':
        values[input.name] = input.default;
        break;
      case 'choice':
        values[input.name] = input.default ?? input.options[0] ?? '';
        break;
      default:
        values[input.name] = input.default ?? '';
    }
  }
  return values;
}

/**
 * Starting a run (spec §9.1): a greyed-out action never starts; one with
 * inputs asks for them in one dialog whose Run is also the confirmation;
 * otherwise a `confirm` or unreviewed action (spec §32.2) asks in the
 * confirm dialog first.
 */
@Service()
export class ActionStarter {
  private readonly commands = inject(Commands);
  private readonly runs = inject(RunStore);

  readonly dialog = signal<StartDialog | null>(null);

  private pending: Pending | null = null;
  /** Bumped by every resolve, so only the latest answer shows. */
  private resolving = 0;

  /** Clicking `action` in `place`, with the selection of the pane it was clicked in. */
  async request(
    place: LaunchPlace,
    action: PlacedAction,
    selection: Selection,
    { test = null, values }: RequestOptions = {},
  ): Promise<void> {
    if (this.runs.reason(action) !== null) return;
    if (action.inputs.length === 0 && !action.confirm && !action.unreviewed) {
      return this.runs.run(action, { place, selection, values: {}, test });
    }
    this.pending = { place, action, selection, test };
    const inputs = action.inputs.length > 0;
    this.dialog.set({
      kind: inputs ? 'inputs' : 'confirm',
      title: action.label,
      message: !inputs && action.confirm?.kind === 'message' ? action.confirm.message : null,
      inputs: action.inputs,
      values: { ...initialValues(action.inputs), ...values },
      command: inputs ? null : action.resolved,
      reason: null,
      branches: [],
      unreviewed: action.unreviewed,
    });
    if (!inputs) return;
    const branches = action.inputs.some((input) => input.type === 'branch')
      ? this.loadBranches()
      : Promise.resolve();
    await Promise.all([this.resolve(), branches]);
  }

  /** The user changed an input: the dialog's command follows (spec §6.4). */
  setValue(name: string, value: string | boolean): Promise<void> {
    const dialog = this.dialog();
    if (!dialog) return Promise.resolve();
    this.dialog.set({ ...dialog, values: { ...dialog.values, [name]: value } });
    return this.resolve();
  }

  /** Run: starts the run with the dialog's values, unless its command can't resolve. */
  async confirm(): Promise<void> {
    const dialog = this.dialog();
    const pending = this.pending;
    if (!dialog || !pending || dialog.command === null) return;
    this.close();
    await this.runs.run(
      pending.action,
      {
        place: pending.place,
        selection: pending.selection,
        values: dialog.values,
        test: pending.test,
      },
      dialog.command,
    );
  }

  /** Esc or Cancel: aborts. */
  cancel(): void {
    this.close();
  }

  private close(): void {
    this.resolving++;
    this.pending = null;
    this.dialog.set(null);
  }

  private async resolve(): Promise<void> {
    const pending = this.pending;
    const values = this.dialog()?.values;
    if (!pending || !values) return;
    const resolving = ++this.resolving;
    let command: string | null = null;
    let reason: string | null = null;
    try {
      command = await this.commands.resolveCommand(
        pending.place,
        pending.action.id,
        pending.selection,
        values,
        pending.test?.draft ?? null,
      );
    } catch (message) {
      reason = String(message);
    }
    const dialog = this.dialog();
    if (resolving !== this.resolving || !dialog) return;
    this.dialog.set({ ...dialog, command, reason });
  }

  private async loadBranches(): Promise<void> {
    const pending = this.pending;
    let branches: string[] = [];
    try {
      branches = await this.commands.localBranches();
    } catch {
      // The picker stays empty; typing a name still works.
    }
    const dialog = this.dialog();
    if (dialog && this.pending === pending) this.dialog.set({ ...dialog, branches });
  }
}
