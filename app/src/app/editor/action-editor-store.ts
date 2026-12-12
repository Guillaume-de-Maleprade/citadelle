import { Service, computed, effect, inject, signal, untracked } from '@angular/core';

import {
  Action,
  EditorFields,
  Commands,
  EditorState,
  EditorView,
  ConfigChangeView,
  Place,
  Selection,
} from '../commands/commands';
import { ConfigStore } from '../config-store';
import { copySelection } from '../current-selection';
import { UiCommandHooks } from '../keyboard/ui-command-hooks';
import { ActionStarter } from '../runs/action-starter';
import { RunStore } from '../runs/run-store';
import { draftAction, duplicateFields, fieldsOf, idFromLabel, newFields } from './editor-fields';

/** The editor open on one action (spec §33). */
interface Editing {
  isNew: boolean;
  /** The action as it was when the editor opened; `null` for a new one. */
  original: Action | null;
  unreviewedChanges: string[];
  fields: EditorFields;
  /** The id was typed by hand: the label no longer fills it. */
  idTyped: boolean;
  /** Save to the repo file rather than the user file. */
  toRepo: boolean;
  /** The selection when the dialog opened: the preview and Test use it. */
  selection: Selection;
  tab: 'fields' | 'history';
  /** History opened from the Unreviewed bar: the agent's change is singled out. */
  seeingChange: boolean;
  /** Reopen the actions list on close. */
  fromList: boolean;
}

/** The Remove confirm dialog showing (spec §33.4). */
export interface RemoveConfirm {
  id: string;
  title: string;
  lines: string[];
}

/**
 * Remove shows only for an action whose top entry defines it in the user or
 * repo file. An override has Reset to built-in; a built-in has Disable.
 */
export function canRemove(action: Action): boolean {
  return action.layer !== 'builtIn' && action.overriddenBy.length === 0;
}

/** The confirm's text. The file names are twins of Rust's `USER_FILE_NAME` and `REPO_FILE`. */
function removeConfirm(action: Action): RemoveConfirm {
  const repo = action.layer === 'repo';
  const lines = [`This removes it from ${repo ? '.citadelle.toml' : 'config.toml'}.`];
  if (action.shortcut) lines.push(`Its shortcut ${action.shortcut} goes with it.`);
  if (repo) lines.push('This file is committed and shared with the repo.');
  return { id: action.id, title: `Remove action "${action.label}"?`, lines };
}

export interface OpenOptions {
  /** Opened from the actions list: closing goes back to it. */
  fromList?: boolean;
}

/**
 * The action editor dialog (spec §33): one action's fields, its live check
 * and preview for the selection it opened on, Test, Save, History with
 * Undo, Reset to built-in, Remove; and the menus' Disable, Duplicate and
 * Remove.
 */
@Service()
export class ActionEditorStore {
  private readonly commands = inject(Commands);
  private readonly config = inject(ConfigStore);
  private readonly hooks = inject(UiCommandHooks);
  private readonly starter = inject(ActionStarter);
  private readonly runs = inject(RunStore);

  private readonly editing = signal<Editing | null>(null);
  /** The check and preview of the fields as they stand. */
  readonly view = signal<EditorView | null>(null);
  readonly history = signal<ConfigChangeView[]>([]);
  /** A refused save, undo or reset, or why Test can't run. */
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);
  /** The Remove confirm dialog, asked from the editor or an entry menu. */
  readonly removing = signal<RemoveConfirm | null>(null);
  /** The run the last Test started. */
  private readonly testRunId = signal<number | null>(null);
  /** Bumped by every check and history read, so only the latest answer shows. */
  private checks = 0;
  private reads = 0;
  /** An undo went through: the next config reload refills the fields. */
  private undone = false;

  readonly isOpen = computed(() => this.editing() !== null);
  readonly fields = computed(() => this.editing()?.fields ?? null);
  readonly isNew = computed(() => this.editing()?.isNew ?? false);
  readonly tab = computed(() => this.editing()?.tab ?? 'fields');
  readonly original = computed(() => this.editing()?.original ?? null);
  readonly selection = computed(() => this.editing()?.selection ?? null);
  readonly title = computed(() => (this.isNew() ? 'New action' : 'Edit action'));
  /** An edit of a built-in: it saves as an override in the user file. */
  readonly builtIn = computed(() => this.original()?.layer === 'builtIn');
  /** The repo file defines the edited action. */
  readonly repoAction = computed(() => this.original()?.layer === 'repo');
  /** The edited action shows Remove in the footer. */
  readonly removable = computed(() => {
    const original = this.original();
    return !this.isNew() && !!original && canRemove(original);
  });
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
    if (!this.unreviewed() || this.tab() !== 'history' || !this.editing()?.seeingChange)
      return null;
    return this.history().find((change) => change.writer === 'mcp')?.id ?? null;
  });
  /** The check's errors and warnings, by field. */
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
      const edit: EditorState = {
        fields: editing.fields,
        isNew: editing.isNew,
        toRepo: this.toRepo(),
      };
      const check = ++this.checks;
      untracked(() => {
        void this.commands
          .editorView(edit, editing.selection)
          .then((view) => {
            if (check === this.checks) this.view.set(view);
          })
          .catch((error) => {
            if (check === this.checks) this.error.set(String(error));
          });
      });
    });
    // After an undo the fields show the action as the reload brings it back;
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
            fields: fieldsOf(now),
            unreviewedChanges: this.config.unreviewedChanges()[now.id] ?? [],
          });
        }
      });
    });
  }

  /** New action, with `place` ticked when it opened from one (spec §33.1). */
  openNew(place: Place | null, selection: Selection, options: OpenOptions = {}): void {
    this.start(null, newFields(place), selection, options);
  }

  /** Edit action… on an effective action. */
  openEdit(id: string, selection: Selection, options: OpenOptions = {}): void {
    const action = this.find(id);
    if (!action) return;
    this.start(action, fieldsOf(action), selection, options);
    void this.readHistory();
  }

  /** Duplicate… (spec §33.4): a new action prefilled from this one. */
  duplicate(id: string, selection: Selection): void {
    const action = this.find(id);
    if (!action) return;
    this.start(null, duplicateFields(action), selection, {});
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

  /** Remove (spec §33.4): asks first; a built-in or an override is never asked. */
  askRemove(id: string): void {
    const action = this.find(id);
    if (action && canRemove(action)) this.removing.set(removeConfirm(action));
  }

  /** The editor footer's Remove, on the edited action. */
  remove(): void {
    const original = this.original();
    if (original) this.askRemove(original.id);
  }

  cancelRemove(): void {
    this.removing.set(null);
  }

  /**
   * The confirm's Remove: removes the entry from the file holding it. The
   * editor open on it closes; on a failure it stays open with a toast.
   */
  async confirmRemove(): Promise<void> {
    const removing = this.removing();
    if (!removing) return;
    this.removing.set(null);
    try {
      await this.commands.removeAction(removing.id);
    } catch (error) {
      this.runs.reportWriteFailure(
        'Remove',
        `remove ${removing.id}`,
        String(error),
        'Nothing changed.',
      );
      return;
    }
    if (this.original()?.id === removing.id) this.close();
  }

  /** A field changed. On a new action the label fills the id until it is typed. */
  update(changes: Partial<EditorFields>): void {
    const editing = this.editing();
    if (!editing) return;
    const fields = { ...editing.fields, ...changes };
    if (editing.isNew && !editing.idTyped && changes.label !== undefined) {
      fields.id = idFromLabel(changes.label);
    }
    this.patch({ fields });
  }

  /** The id is editable until the first save; then it is fixed. */
  setId(id: string): void {
    const editing = this.editing();
    if (!editing?.isNew) return;
    this.patch({ fields: { ...editing.fields, id }, idTyped: true });
  }

  setSaveTo(toRepo: boolean): void {
    this.patch({ toRepo });
  }

  toggleHistory(): void {
    const editing = this.editing();
    if (editing)
      this.patch({ tab: editing.tab === 'history' ? 'fields' : 'history', seeingChange: false });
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
      await this.commands.saveEditorFields(
        { fields: editing.fields, isNew: editing.isNew, toRepo: this.toRepo() },
        editing.unreviewedChanges,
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
   * Test (spec §33.2): runs the editor's fields for real on the selection the dialog
   * opened on, inputs and confirm first; its output shows under the preview.
   */
  async test(): Promise<void> {
    const editing = this.editing();
    const view = this.view();
    if (!editing || !view) return;
    const problem = Object.values(view.errors)[0];
    const action = draftAction(editing.fields, view.preview);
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
      test: {
        draft: { fields: structuredClone(editing.fields), toRepo: this.toRepo() },
        onRun: (runId) => this.testRunId.set(runId),
      },
    });
  }

  private start(
    original: Action | null,
    fields: EditorFields,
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
      unreviewedChanges: original ? (this.config.unreviewedChanges()[original.id] ?? []) : [],
      fields,
      idTyped: false,
      // The editor edits the file that defines the action (spec §33.2).
      toRepo: original?.layer === 'repo',
      selection: copySelection(selection),
      tab: 'fields',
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
