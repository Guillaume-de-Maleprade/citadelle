import { Service, computed, effect, inject, signal, untracked } from '@angular/core';

import {
  Action,
  ActionForm,
  Commands,
  FormEdit,
  FormView,
  HistoryEntry,
  Place,
  Selection,
} from '../commands/commands';
import { ConfigStore } from '../config-store';
import { copySelection } from '../current-selection';
import { UiCommandHooks } from '../keyboard/ui-command-hooks';
import { ActionStarter } from '../runs/action-starter';
import { RunStore } from '../runs/run-store';
import { draftAction, duplicateForm, formOf, idFromLabel, newForm } from './action-form';

/** The editor open on one action (spec §33). */
interface Editing {
  isNew: boolean;
  /** The action as it was when the editor opened; `null` for a new one. */
  original: Action | null;
  reviewRevisions: string[];
  form: ActionForm;
  /** The id was typed by hand: the label no longer fills it. */
  idTyped: boolean;
  /** Save to the repo file rather than the user file. */
  toRepo: boolean;
  /** The selection when the dialog opened: the preview and Test use it. */
  selection: Selection;
  tab: 'form' | 'history';
  /** History opened from the Unreviewed bar: the agent's change is singled out. */
  seeingChange: boolean;
  /** Reopen the actions list on close. */
  fromList: boolean;
}

export interface OpenOptions {
  /** Opened from the actions list: closing goes back to it. */
  fromList?: boolean;
}

/**
 * The action editor dialog (spec §33): one action's form, its live check
 * and preview for the selection it opened on, Test, Save, History with
 * Undo, Reset to built-in; and the menus' Disable and Duplicate.
 */
@Service()
export class ActionEditorStore {
  private readonly commands = inject(Commands);
  private readonly config = inject(ConfigStore);
  private readonly hooks = inject(UiCommandHooks);
  private readonly starter = inject(ActionStarter);
  private readonly runs = inject(RunStore);

  private readonly editing = signal<Editing | null>(null);
  /** The check and preview of the form as it stands. */
  readonly view = signal<FormView | null>(null);
  readonly history = signal<HistoryEntry[]>([]);
  /** A refused save, undo or reset, or why Test can't run. */
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);
  /** The run the last Test started. */
  private readonly testRunId = signal<number | null>(null);
  /** Bumped by every check and history read, so only the latest answer shows. */
  private checks = 0;
  private reads = 0;
  /** An undo went through: the next config reload refills the form. */
  private undone = false;

  readonly isOpen = computed(() => this.editing() !== null);
  readonly form = computed(() => this.editing()?.form ?? null);
  readonly isNew = computed(() => this.editing()?.isNew ?? false);
  readonly tab = computed(() => this.editing()?.tab ?? 'form');
  readonly original = computed(() => this.editing()?.original ?? null);
  readonly selection = computed(() => this.editing()?.selection ?? null);
  readonly title = computed(() => (this.isNew() ? 'New action' : 'Edit action'));
  /** An edit of a built-in: it saves as an override in the user file. */
  readonly builtIn = computed(() => this.original()?.layer === 'builtIn');
  readonly toRepo = computed(() => !this.builtIn() && (this.editing()?.toRepo ?? false));
  /** Its latest change came over MCP (spec §32.2): the Unreviewed bar shows. */
  readonly unreviewed = computed(() => {
    const original = this.original();
    return !!original && this.config.unreviewed().has(original.id);
  });
  /**
   * The agent's change the Unreviewed bar links to (spec §32.2, §33.2): the
   * newest one over MCP, singled out in History when the bar opened it.
   */
  readonly linkedChange = computed(() => {
    if (!this.unreviewed() || this.tab() !== 'history' || !this.editing()?.seeingChange) return null;
    return this.history().find((change) => change.writer === 'mcp')?.id ?? null;
  });
  /** The check's errors and warnings, by form field. */
  readonly errors = computed(() => this.view()?.errors ?? {});
  readonly warnings = computed(() => this.view()?.warnings ?? {});
  readonly canSave = computed(() => {
    const view = this.view();
    return !!view && Object.keys(view.errors).length === 0 && !this.saving();
  });
  readonly testRun = computed(() => {
    const id = this.testRunId();
    return id === null ? null : (this.runs.log().find((entry) => entry.runId === id) ?? null);
  });

  constructor() {
    effect(() => {
      const editing = this.editing();
      if (!editing) return;
      const edit: FormEdit = { form: editing.form, isNew: editing.isNew, toRepo: this.toRepo() };
      const check = ++this.checks;
      untracked(() => {
        void this.commands
          .actionFormView(edit, editing.selection)
          .then((view) => {
            if (check === this.checks) this.view.set(view);
          })
          .catch((error) => {
            if (check === this.checks) this.error.set(String(error));
          });
      });
    });
    // After an undo the form shows the action as the reload brings it back;
    // undoing its creation removes it, and the editor has nothing left.
    effect(() => {
      const actions = this.config.actions();
      untracked(() => {
        const original = this.original();
        if (!original || this.isNew()) return;
        const now = actions.find((action) => action.id === original.id);
        if (!now) return this.close();
        if (this.undone && now !== original) {
          this.undone = false;
          this.patch({
            original: now,
            form: formOf(now),
            reviewRevisions: this.config.reviewRevisions()[now.id] ?? [],
          });
        }
      });
    });
  }

  /** New action, with `place` ticked when it opened from one (spec §33.1). */
  openNew(place: Place | null, selection: Selection, options: OpenOptions = {}): void {
    this.start(null, newForm(place), selection, options);
  }

  /** Edit action… on an effective action. */
  openEdit(id: string, selection: Selection, options: OpenOptions = {}): void {
    const action = this.find(id);
    if (!action) return;
    this.start(action, formOf(action), selection, options);
    void this.readHistory();
  }

  /** Duplicate… (spec §33.4): a new action prefilled from this one. */
  duplicate(id: string, selection: Selection): void {
    const action = this.find(id);
    if (!action) return;
    this.start(null, duplicateForm(action), selection, {});
    this.patch({ idTyped: true });
  }

  /** Disable (spec §33.4): `enabled = false` in the file holding the action. */
  async disable(id: string): Promise<void> {
    try {
      await this.commands.disableAction(id);
    } catch (error) {
      this.runs.reportWriteFailure('Disable', `disable ${id}`, String(error), 'Nothing changed.');
    }
  }

  /** A form field changed. On a new action the label fills the id until it is typed. */
  update(changes: Partial<ActionForm>): void {
    const editing = this.editing();
    if (!editing) return;
    const form = { ...editing.form, ...changes };
    if (editing.isNew && !editing.idTyped && changes.label !== undefined) {
      form.id = idFromLabel(changes.label);
    }
    this.patch({ form });
  }

  /** The id is editable until the first save; then it is fixed. */
  setId(id: string): void {
    const editing = this.editing();
    if (!editing?.isNew) return;
    this.patch({ form: { ...editing.form, id }, idTyped: true });
  }

  setSaveTo(toRepo: boolean): void {
    this.patch({ toRepo });
  }

  toggleHistory(): void {
    const editing = this.editing();
    if (editing)
      this.patch({ tab: editing.tab === 'history' ? 'form' : 'history', seeingChange: false });
  }

  /** The Unreviewed bar's link: History, with the agent's change singled out. */
  seeChange(): void {
    this.patch({ tab: 'history', seeingChange: true });
  }

  async save(): Promise<void> {
    const editing = this.editing();
    if (!editing || !this.canSave()) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.commands.saveActionForm(
        { form: editing.form, isNew: editing.isNew, toRepo: this.toRepo() },
        editing.reviewRevisions,
      );
      this.close();
    } catch (error) {
      this.error.set(String(error));
    } finally {
      this.saving.set(false);
    }
  }

  cancel(): void {
    this.close();
  }

  /** Undo works only on the action's newest change (spec §33.3); the backend refuses others. */
  async undo(changeId: string): Promise<void> {
    this.error.set(null);
    try {
      await this.commands.undoChange(changeId);
      this.undone = true;
    } catch (error) {
      this.error.set(String(error));
      return;
    }
    await this.readHistory();
  }

  /** Reset to built-in: removes the override from the user file. */
  async resetToBuiltIn(): Promise<void> {
    const original = this.original();
    if (!original || !this.builtIn()) return;
    this.error.set(null);
    try {
      await this.commands.resetAction(original.id);
      this.close();
    } catch (error) {
      this.error.set(String(error));
    }
  }

  /**
   * Test (spec §33.2): runs the form for real on the selection the dialog
   * opened on, inputs and confirm first; its output shows under the preview.
   */
  async test(): Promise<void> {
    const editing = this.editing();
    const view = this.view();
    if (!editing || !view) return;
    const problem = Object.values(view.errors)[0];
    const action = draftAction(editing.form, view.preview);
    if (problem || action.greyed) {
      this.error.set(`Can't test: ${problem ?? action.greyed}`);
      return;
    }
    if (this.runs.reason(action)) {
      this.error.set(`Can't test: ${this.runs.reason(action)}`);
      return;
    }
    this.error.set(null);
    await this.starter.request(null, action, copySelection(editing.selection), {
      draft: { form: structuredClone(editing.form), toRepo: this.toRepo() },
      onRun: (runId) => this.testRunId.set(runId),
    });
  }

  private start(
    original: Action | null,
    form: ActionForm,
    selection: Selection,
    options: OpenOptions,
  ): void {
    if (options.fromList) this.hooks.closeDialog();
    this.view.set(null);
    this.history.set([]);
    this.error.set(null);
    this.testRunId.set(null);
    this.editing.set({
      isNew: original === null,
      original,
      reviewRevisions: original ? (this.config.reviewRevisions()[original.id] ?? []) : [],
      form,
      idTyped: false,
      toRepo: false,
      selection: copySelection(selection),
      tab: 'form',
      seeingChange: false,
      fromList: options.fromList ?? false,
    });
  }

  private close(): void {
    const editing = this.editing();
    this.checks++;
    this.reads++;
    this.editing.set(null);
    this.view.set(null);
    this.testRunId.set(null);
    if (editing?.fromList) this.hooks.dialog.set('actions');
  }

  private patch(changes: Partial<Editing>): void {
    const editing = this.editing();
    if (editing) this.editing.set({ ...editing, ...changes });
  }

  private find(id: string): Action | undefined {
    return this.config.actions().find((action) => action.id === id);
  }

  private async readHistory(): Promise<void> {
    const original = this.original();
    if (!original) return;
    const read = ++this.reads;
    try {
      const history = await this.commands.actionHistory(original.id);
      if (read === this.reads) this.history.set(history);
    } catch (error) {
      if (read === this.reads) this.error.set(String(error));
    }
  }
}
