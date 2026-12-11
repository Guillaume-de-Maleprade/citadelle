import { Signal, computed, signal } from '@angular/core';

import { Commands, Commit, HistoryOrder, HistoryScope, SideChain } from '../commands/commands';
import { HistorySelection, click } from './history-selection';
import { OpenMerges, closeMerge, openMerge, shownInside, visibleHistory } from './merge-collapse';

/** What merge collapse needs from the history list that owns it. */
export interface CollapsibleHistory {
  readonly commands: Commands;
  readonly order: Signal<HistoryOrder>;
  readonly scope: Signal<HistoryScope>;
  /** The scope's pages read so far, newest first. */
  readonly pages: Signal<readonly Commit[]>;
  /** The list's rows, which `rows` below feeds. */
  readonly commits: Signal<readonly Commit[]>;
  readonly selectedShas: Signal<readonly string[]>;
  /** Bumped on every repo switch, so a late answer from the old repo is dropped. */
  generation(): number;
  /** Shows a failure as a toast. */
  fail(message: unknown): void;
  /** Changes the rows, the selection following its commits by SHA. */
  changeRows(change: () => void): void;
  select(selection: HistorySelection): Promise<void>;
}

/** The merges a tab had expanded, kept while another tab shows (`docs/spec/tabs.md`). */
export interface KeptMerges {
  open: OpenMerges;
  sides: ReadonlyMap<string, readonly SideChain[]>;
}

/**
 * The merges expanded in the history list and their side chains (spec §14).
 * Never saved to disk: a repo opens, and a scope or order starts, with every
 * merge collapsed; a tab shown again keeps its own.
 */
export class MergeStore {
  private readonly open = signal<OpenMerges>(new Map());
  /** Each merge's sides as read when it first expanded, for the open repo: commits never change. */
  private sides = new Map<string, readonly SideChain[]>();

  /** The rows and their graph with merges collapsed; `null` otherwise. */
  readonly rows = computed(() =>
    this.history.order() === 'firstParent'
      ? visibleHistory(this.history.pages(), this.open())
      : null,
  );

  /** True once every merge the list shows is expanded, nested ones included. */
  readonly allExpanded = computed(() => {
    const open = this.open();
    return this.history
      .commits()
      .every((commit) => commit.parents.length < 2 || open.has(commit.sha));
  });

  constructor(private readonly history: CollapsibleHistory) {}

  /** Collapses every merge, as a new scope or order starts. */
  collapseAll(): void {
    this.open.set(new Map());
  }

  /** The expanded merges and their sides, for a tab's kept view. */
  save(): KeptMerges {
    return { open: this.open(), sides: this.sides };
  }

  /** A tab shows again with the merges it had expanded. */
  restore(kept: KeptMerges): void {
    this.open.set(kept.open);
    this.sides = new Map(kept.sides);
  }

  /** Collapses every merge and forgets their sides, as another repo opens. */
  reset(): void {
    this.collapseAll();
    this.sides = new Map();
  }

  /**
   * The merges hiding `sha`, outermost first; `[]` when nothing hides it,
   * merge collapse off included, `null` when the scope lacks it.
   */
  async hidingMerges(sha: string): Promise<string[] | null> {
    if (this.history.order() !== 'firstParent') return [];
    const generation = this.history.generation();
    try {
      return await this.history.commands.hidingMerges(this.history.scope(), sha);
    } catch (message) {
      if (generation === this.history.generation()) this.history.fail(message);
      return null;
    }
  }

  /** Expands a merge shown in the list, reading its sides the first time; false when it cannot. */
  async expand(sha: string): Promise<boolean> {
    const merge = this.history.commits().find((commit) => commit.sha === sha);
    if (this.history.order() !== 'firstParent' || !merge || merge.parents.length < 2) return false;
    let sides = this.sides.get(sha);
    if (!sides) {
      const generation = this.history.generation();
      try {
        sides = await this.history.commands.mergeSides(merge);
      } catch (message) {
        if (generation === this.history.generation()) this.history.fail(message);
        return false;
      }
      if (generation !== this.history.generation()) return false;
      this.sides.set(sha, sides);
    }
    const read = sides;
    if (!this.open().has(sha)) {
      this.history.changeRows(() => this.open.update((open) => openMerge(open, sha, read)));
    }
    return true;
  }

  /**
   * Expands every merge the list shows, then the merges their sides show,
   * until none is left collapsed. Sides are read together, a level at a time.
   */
  async expandEvery(): Promise<void> {
    if (this.history.order() !== 'firstParent') return;
    const generation = this.history.generation();
    for (;;) {
      const open = this.open();
      const closed = this.history
        .commits()
        .filter((commit) => commit.parents.length > 1 && !open.has(commit.sha));
      if (!closed.length) return;
      let read: (readonly SideChain[])[];
      try {
        read = await Promise.all(closed.map((merge) => this.readSides(merge)));
      } catch (message) {
        if (generation === this.history.generation()) this.history.fail(message);
        return;
      }
      if (generation !== this.history.generation()) return;
      this.history.changeRows(() =>
        this.open.update((open) =>
          closed.reduce((next, merge, i) => openMerge(next, merge.sha, read[i]), open),
        ),
      );
    }
  }

  /** Collapses every expanded merge, selecting a merge whose side held the selection. */
  async collapseEvery(): Promise<void> {
    const listed = new Set(this.history.pages().map((commit) => commit.sha));
    for (const sha of this.open().keys()) {
      if (listed.has(sha)) await this.collapse(sha);
    }
    if (this.open().size) this.history.changeRows(() => this.collapseAll());
  }

  /** A merge's sides, read once per repo: commits never change. */
  private async readSides(merge: Commit): Promise<readonly SideChain[]> {
    let sides = this.sides.get(merge.sha);
    if (!sides) {
      sides = await this.history.commands.mergeSides(merge);
      this.sides.set(merge.sha, sides);
    }
    return sides;
  }

  /**
   * Collapses a merge and every merge expanded inside it, selecting it when
   * the selection was inside.
   */
  async collapse(sha: string): Promise<void> {
    const open = this.open();
    if (!open.has(sha)) return;
    const pages = this.history.pages();
    const inside = shownInside(pages, open, sha);
    const hidesSelection = this.history.selectedShas().some((selected) => inside.has(selected));
    this.history.changeRows(() => this.open.set(closeMerge(pages, open, sha)));
    if (hidesSelection) {
      await this.history.select(
        click(this.history.commits().findIndex((commit) => commit.sha === sha)),
      );
    }
  }
}
