import { Signal, computed, signal } from '@angular/core';

import { Commands, Commit, HistoryOrder, HistoryScope, SideChain } from '../commands/commands';
import { HistorySelection, click } from './history-selection';
import { OpenMerges, closeMerge, openMerge, shownInside, visibleHistory } from './merge-collapse';
import { RowRange } from './row-window';
import { sharedRead } from '../shared-read';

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
  /** Resolves once no history page is being read; true when it waited for one. */
  idle(): Promise<boolean>;
}

/** How many rows above and below the shown ones have their merges read ahead. */
const AHEAD_ROWS = 50;
/** How deep reading ahead goes into the sides it read: 1 reads the merges a side shows. */
const AHEAD_DEPTH = 1;
/** How long, in ms, no page must be read before reading ahead goes on, so paging runs alone. */
const PAGING_PAUSE = 200;
/** How many side chain reads run at once, so expanding every merge starts few git reads. */
const SIDE_READS = 4;

/** Runs at most `size` reads at once; the others wait their turn. */
class ReadSlots {
  private readonly waiting: (() => void)[] = [];

  constructor(private free: number) {}

  async run<T>(read: () => Promise<T>): Promise<T> {
    if (this.free > 0) this.free--;
    else await new Promise<void>((turn) => this.waiting.push(turn));
    try {
      return await read();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.free++;
    }
  }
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
  /**
   * Each merge's sides as read ahead or when it first expanded, kept until
   * the next refresh: commits never change.
   */
  private sides = new Map<string, readonly SideChain[]>();
  /** The side chain reads in flight, by merge, shared by reading ahead and expanding. */
  private reading = new Map<string, Promise<readonly SideChain[]>>();
  /** Bumped when a read ahead starts or the kept sides go, so an older one stops. */
  private aheadRun = 0;
  /** The read ahead running now. */
  private ahead: Promise<void> = Promise.resolve();
  /** The rows the list shows now; reading ahead starts from them. */
  private shownRows: RowRange = { start: 0, end: 0 };
  private readonly slots = new ReadSlots(SIDE_READS);

  /** The rows and their graph with merges collapsed; `null` otherwise. */
  readonly rows = computed(() =>
    this.history.order() === 'firstParent'
      ? visibleHistory(this.history.pages(), this.open())
      : null,
  );

  /**
   * True once every merge the list shows is expanded, nested ones included;
   * false while it shows none, so the header offers to expand.
   */
  readonly allExpanded = computed(() => {
    const open = this.open();
    const merges = this.history.commits().filter((commit) => commit.parents.length > 1);
    return merges.length > 0 && merges.every((merge) => open.has(merge.sha));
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
    this.forget();
  }

  /** Forgets the kept sides, as the history is read again; expanded merges stay. */
  forget(): void {
    this.sides = new Map();
    this.reading = new Map();
    this.aheadRun++;
  }

  /** The list shows other rows: reading ahead starts again from them. */
  showRows(rows: RowRange): void {
    this.shownRows = rows;
    this.readAhead();
  }

  /**
   * Reads, in the background, the sides of the merges near the shown rows
   * and of the merges inside those sides, shown rows first, so expanding is
   * instant (spec §14). It reads one side at a time, only once no page has
   * been read for a moment; a later call or a refresh stops it. `fresh`, as
   * the history is read again, first forgets the sides kept so far.
   */
  readAhead(fresh = false): void {
    if (fresh) this.forget();
    if (this.history.order() !== 'firstParent') return;
    const run = ++this.aheadRun;
    this.ahead = this.runAhead(run);
  }

  /** Resolves once the latest read ahead has ended. */
  async readAheadDone(): Promise<void> {
    let ahead: Promise<void>;
    do {
      ahead = this.ahead;
      await ahead;
    } while (ahead !== this.ahead);
  }

  private async runAhead(run: number): Promise<void> {
    // Let the page show first.
    await new Promise((shown) => setTimeout(shown));
    await this.pagingPaused();
    if (run !== this.aheadRun) return;
    const queue = this.nearMerges().map((merge) => ({ merge, depth: 0 }));
    const queued = new Set(queue.map(({ merge }) => merge.sha));
    // The loop also takes the merges pushed while it runs.
    for (const { merge, depth } of queue) {
      await this.pagingPaused();
      if (run !== this.aheadRun) return;
      let sides: readonly SideChain[];
      try {
        sides = await this.readSides(merge);
      } catch {
        continue; // Expanding it reads it again and reports the failure.
      }
      if (depth === AHEAD_DEPTH) continue;
      for (const commit of sides.flatMap((side) => side.commits)) {
        if (commit.parents.length < 2 || queued.has(commit.sha)) continue;
        queued.add(commit.sha);
        queue.push({ merge: commit, depth: depth + 1 });
      }
    }
  }

  /** The merges on the shown rows, then on the rows below and above them. */
  private nearMerges(): Commit[] {
    const rows = this.history.commits();
    const { start, end } = this.shownRows;
    return [
      ...rows.slice(start, end),
      ...rows.slice(end, end + AHEAD_ROWS),
      ...rows.slice(Math.max(0, start - AHEAD_ROWS), start),
    ].filter((commit) => commit.parents.length > 1);
  }

  /** Resolves once no page has been read for `PAGING_PAUSE` ms. */
  private async pagingPaused(): Promise<void> {
    while (await this.history.idle()) {
      await new Promise((later) => setTimeout(later, PAGING_PAUSE));
    }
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
        sides = await this.readSides(merge);
      } catch (message) {
        if (generation === this.history.generation()) this.history.fail(message);
        return false;
      }
      if (generation !== this.history.generation()) return false;
    }
    const read = sides;
    if (!this.open().has(sha)) {
      this.history.changeRows(() => this.open.update((open) => openMerge(open, sha, read)));
    }
    return true;
  }

  /**
   * Expands every merge the list shows, then the merges their sides show,
   * until none is left collapsed. Sides are read a level at a time, at most
   * `SIDE_READS` at once.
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

  /** A merge's sides, read once until the next refresh; a read in flight is shared. */
  private readSides(merge: Commit): Promise<readonly SideChain[]> {
    const kept = this.sides.get(merge.sha);
    if (kept) return Promise.resolve(kept);
    const sides = this.sides;
    return sharedRead(this.reading, merge.sha, async () => {
      const chains = await this.slots.run(() => this.history.commands.mergeSides(merge));
      sides.set(merge.sha, chains);
      return chains;
    });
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
