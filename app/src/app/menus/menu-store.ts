import { DestroyRef, Service, inject, signal } from '@angular/core';

import { Commands, Place, PlacedAction, Selection } from '../commands/commands';
import { ActionStarter } from '../runs/action-starter';
import { CurrentSelection, copySelection } from '../current-selection';
import { RunStore } from '../runs/run-store';
import { TwoClick } from '../confirm/two-click';
import { ViewSync } from '../refresh/view-sync';

/** A UI-built menu entry (Stage file, …), listed before the place's actions. */
export interface MenuEntry {
  label: string;
  run: () => void;
  greyed?: () => string | null;
  confirm?: boolean;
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
    options: { omitActions?: string[]; uiOnly?: boolean } = {},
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
    this.menu.set({ at, place, selection, entries, actions: null });
    let actions: PlacedAction[] = [];
    try {
      if (!options.uiOnly) actions = (await this.commands.placeActions(place, selection))
        .filter((action) => !options.omitActions?.includes(action.id));
    } catch {
      // The UI-built entries still show.
    }
    const menu = this.menu();
    if (generation === this.generation && menu) this.menu.set({ ...menu, actions });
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
    if (entry.greyed?.()) return;
    if (entry.confirm) {
      if (this.armedEntry() !== entry) { this.entryConfirm.disarm(); this.armedEntry.set(entry); }
      if (!this.entryConfirm.click()) return;
    }
    this.close();
    entry.run();
  }

  disarmEntry(): void { this.entryConfirm.disarm(); this.armedEntry.set(null); }

  /** Clicking an action starts a run (spec §20, §9.1). */
  async choose(action: PlacedAction): Promise<void> {
    const menu = this.menu();
    if (!menu) return;
    this.close();
    await this.starter.request(menu.place, action, menu.selection);
  }
}
