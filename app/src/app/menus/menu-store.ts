import { DestroyRef, Service, inject, signal } from '@angular/core';

import { Commands, Place, PlacedAction, Selection } from '../commands/commands';
import { ActionStarter } from '../runs/action-starter';
import { CurrentSelection, copySelection } from '../current-selection';
import { RunStore } from '../runs/run-store';
import { TwoClick } from '../confirm/two-click';
import { ViewSync } from '../refresh/view-sync';
import { ActionEditorStore, canRemove } from '../editor/action-editor-store';

/** A UI-built menu entry (Stage file, …), listed before the place's actions. */
export interface MenuEntry {
  label: string;
  run: () => void;
  greyed?: () => string | null;
  confirm?: boolean;
  /** A submenu, opened from this entry; its own `run` is never called. */
  children?: MenuEntry[];
}

export interface MenuOptions {
  /** Action ids left out of the place's actions. */
  omitActions?: string[];
  /**
   * Only the UI-built entries, no place actions (a stash row, an action's
   * entry menu). The New ‹place› action… footer still ends it (spec §33.1).
   */
  uiOnly?: boolean;
  /** The actions to list, already placed, instead of reading the place's (the toolbar's ⋯ menu). */
  actions?: PlacedAction[];
}

/** The context menu showing. */
export interface ContextMenu {
  /** Where it opened, in window pixels. */
  at: { x: number; y: number };
  place: Place;
  /** Filled from the pane the menu opened in (spec §20). */
  selection: Selection;
  entries: MenuEntry[];
  /** The place's actions in place order; `null` until read. */
  actions: PlacedAction[] | null;
  /** New ‹place› action…, last in every context menu (spec §33.1). */
  footer: MenuEntry;
}

/** "New commit action…" */
export function newActionLabel(place: Place): string {
  return `New ${place} action…`;
}

/**
 * The `commit`, `working`, `file` and `branch` context menus (spec §20): the
 * UI-built entries first, then the place's actions in place order, greyed-out
 * ones kept with their reason. One menu at a time.
 */
@Service()
export class MenuStore {
  private readonly currentSelection = inject(CurrentSelection);
  private readonly commands = inject(Commands);
  private readonly runs = inject(RunStore);
  private readonly starter = inject(ActionStarter);
  private readonly sync = inject(ViewSync);
  private readonly editor = inject(ActionEditorStore);
  private release: (() => void) | null = null;

  readonly menu = signal<ContextMenu | null>(null);
  readonly entryConfirm = new TwoClick();
  readonly armedEntry = signal<MenuEntry | null>(null);

  /** Bumped by every open and close, so a late answer is dropped. */
  private generation = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.close());
  }

  async open(
    at: { x: number; y: number },
    place: Place,
    selection: Selection,
    entries: MenuEntry[] = [],
    options: MenuOptions = {},
  ): Promise<void> {
    this.disarmEntry();
    this.release ??= this.sync.hold();
    const source = this.currentSelection.source();
    this.currentSelection.set(
      selection,
      selection.kind === 'branch'
        ? 'branches'
        : selection.kind === 'files' && selection.sha
          ? 'details'
          : source,
    );
    selection = copySelection(selection);
    const generation = ++this.generation;
    const footer = this.newActionEntry(place, selection);
    const given = options.uiOnly ? [] : (options.actions ?? null);
    this.menu.set({ at, place, selection, entries, actions: given, footer });
    if (given) return;
    let actions: PlacedAction[] = [];
    try {
      actions = (await this.commands.placeActions(place, selection)).filter(
        (action) => !options.omitActions?.includes(action.id),
      );
    } catch {
      // The UI-built entries still show.
    }
    const menu = this.menu();
    if (generation === this.generation && menu) this.menu.set({ ...menu, actions });
  }

  /**
   * Right-click on a toolbar button or a menu's action entry (spec §33.1):
   * Edit action…, Disable, Duplicate…, Remove (user and repo actions only),
   * then the footer's New ‹place› action….
   * Place and selection default to those of the menu showing.
   */
  async openEntry(
    at: { x: number; y: number },
    action: PlacedAction,
    place: Place | undefined = this.menu()?.place,
    selection: Selection | undefined = this.menu()?.selection,
  ): Promise<void> {
    if (!place || !selection) return;
    const frozen = copySelection(selection);
    const entries: MenuEntry[] = [
      { label: 'Edit action…', run: () => this.editor.openEdit(action.id, frozen) },
      { label: 'Disable', run: () => void this.editor.disable(action.id) },
      { label: 'Duplicate…', run: () => this.editor.duplicate(action.id, frozen) },
    ];
    if (canRemove(action))
      entries.push({ label: 'Remove', run: () => this.editor.askRemove(action.id) });
    await this.open(at, place, selection, entries, { uiOnly: true });
  }

  private newActionEntry(place: Place, selection: Selection): MenuEntry {
    return { label: newActionLabel(place), run: () => this.editor.openNew(place, selection) };
  }

  close(): void {
    this.disarmEntry();
    this.generation++;
    this.menu.set(null);
    this.release?.();
    this.release = null;
  }

  /** The greyed-out reason shown for `action` (spec §6.5), `null` when it can run. */
  reason(action: PlacedAction): string | null {
    return this.runs.reason(action);
  }

  chooseEntry(entry: MenuEntry): void {
    if (entry.greyed?.() || entry.children) return;
    if (entry.confirm) {
      if (this.armedEntry() !== entry) {
        this.entryConfirm.disarm();
        this.armedEntry.set(entry);
      }
      if (!this.entryConfirm.click()) return;
    }
    this.close();
    entry.run();
  }

  disarmEntry(): void {
    this.entryConfirm.disarm();
    this.armedEntry.set(null);
  }

  /** Clicking an action starts a run (spec §20, §9.1). */
  async choose(action: PlacedAction): Promise<void> {
    const menu = this.menu();
    if (!menu) return;
    this.close();
    await this.starter.request(menu.place, action, menu.selection);
  }
}
