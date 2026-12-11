import { Service, computed, inject, signal } from '@angular/core';

import {
  Commands,
  FileDiff,
  HunkPick,
  WorkingDirChanges,
  Zone,
  ZoneFile,
} from '../commands/commands';
import { touchesZones } from '../refresh/repo-changes';
import { RepoViews } from '../refresh/repo-views';
import { ViewSync, deepEqual, traced } from '../refresh/view-sync';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import { CurrentSelection } from '../current-selection';
import { DiffCollapse } from '../diff/collapse';
import {
  LineSelection,
  LinePoint,
  LineSide,
  extendLines,
  hasLinesIn,
  linePicks,
  pickLine,
} from './line-selection';
import { predictMove } from './predict-move';
import { FileSelection, HunkFocus, KeptZones, NO_FILES, NO_ZONES } from './zones-state';

/**
 * The working-directory changes pane's state (spec §16): both zones, the
 * picked files and lines, and every stage, unstage and discard. Writes queue up in
 * order (spec §3); after each one, the zones and the row counts reload.
 */
@Service()
export class ZonesStore {
  private readonly currentSelection = inject(CurrentSelection);
  private readonly collapse = inject(DiffCollapse);
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly runs = inject(RunStore);
  private readonly sync = inject(ViewSync);

  /** Both zones; `null` until read. */
  readonly changes = traced('zones', signal<WorkingDirChanges | null>(null, { equal: deepEqual }));
  readonly files = signal<FileSelection>(NO_FILES);
  readonly lines = signal<LineSelection | null>(null);
  readonly activeZone = signal<Zone>('unstaged');
  readonly focused = signal(NO_ZONES.focused, { equal: deepEqual });
  /** Each zone's expanded flag (spec §16.1): kept per tab, in memory only. */
  readonly open = signal(NO_ZONES.open, { equal: deepEqual });
  /** A zone with no files hides (spec §16.1); Unstaged counts conflicted
   * files. Both show until the first read. */
  readonly shown = computed((): Record<Zone, boolean> => {
    const changes = this.changes();
    if (!changes) return { unstaged: true, staged: true };
    return {
      unstaged: changes.conflicted.length + changes.unstaged.length > 0,
      staged: changes.staged.length > 0,
    };
  }, { equal: deepEqual });
  /** Whether each zone shows its files: a hidden zone never does, and the
   * only shown zone always does, whatever its `open` flag says. */
  readonly expanded = computed((): Record<Zone, boolean> => {
    const shown = this.shown();
    const open = this.open();
    const both = shown.unstaged && shown.staged;
    return {
      unstaged: shown.unstaged && (open.unstaged || !both),
      staged: shown.staged && (open.staged || !both),
    };
  }, { equal: deepEqual });
  /** The Unstaged | Staged divider shows only while both zones are expanded. */
  readonly dividerShown = computed(() => this.expanded().unstaged && this.expanded().staged);
  /** Every file the pane lists, conflicted ones included: what collapse all acts on. */
  readonly allFiles = computed((): FileDiff[] => {
    const changes = this.changes();
    return changes ? [...changes.conflicted, ...changes.unstaged, ...changes.staged] : [];
  });
  private caret: LinePoint | null = null;

  /** The writes so far, chained so each starts after the one before. */
  private queue: Promise<void> = Promise.resolve();
  /** Bumped on every repo switch, so a late read from the old repo is dropped. */
  private generation = 0;
  /** Closes the refresh hold of the gutter drag going (spec §23.5). */
  private releaseDrag: (() => void) | null = null;

  constructor() {
    // Both zones follow the repo (spec §23.3); a working-tree file's diff is
    // part of its zone.
    this.sync.addView((changes) => (touchesZones(changes) ? this.read() : undefined));
    // Switching repo replaces the zones (spec §11); a tab shown again
    // gets its own back (`docs/spec/tabs.md`).
    inject(RepoViews).register<KeptZones>('zones', {
      save: () => ({
        changes: this.changes(),
        files: this.files(),
        lines: this.lines(),
        focused: this.focused(),
        activeZone: this.activeZone(),
        open: this.open(),
      }),
      restore: (kept) => this.restore(kept),
      reset: (root) => {
        this.restore(NO_ZONES);
        if (root !== null) void this.load();
      },
    });
  }

  private restore(kept: KeptZones): void {
    this.generation++;
    this.caret = null;
    this.changes.set(kept.changes);
    this.files.set(kept.files);
    this.lines.set(kept.lines);
    this.focused.set(kept.focused);
    this.activeZone.set(kept.activeZone);
    this.open.set(kept.open);
  }

  /** A click on a zone header: the zone collapses or expands. */
  toggleZone(zone: Zone): void {
    this.open.update((open) => ({ ...open, [zone]: !open[zone] }));
  }

  /** Reads both zones from disk; a failure shows as a toast. */
  async load(): Promise<void> {
    const generation = this.generation;
    try {
      await this.read();
    } catch (message) {
      if (generation === this.generation) this.repos.toast.set(String(message));
    }
  }

  /** Reads both zones from disk; rejects when the read fails. */
  private async read(): Promise<void> {
    const generation = this.generation;
    const changes = await this.commands.workingDirChanges();
    if (generation !== this.generation) return;
    const before = this.changes();
    this.setChanges(changes);
    this.dropMissing(before, changes);
  }

  /** Sets both zones; an active zone that hides passes to the shown one. */
  private setChanges(changes: WorkingDirChanges): void {
    this.changes.set(changes);
    const other = this.activeZone() === 'unstaged' ? 'staged' : 'unstaged';
    if (!this.shown()[this.activeZone()] && this.shown()[other]) this.activeZone.set(other);
  }

  /** Click, Ctrl-click or Shift-click on a file header. */
  clickFile(zone: Zone, path: string, gesture: { ctrl: boolean; shift: boolean }): void {
    this.focusHunk(zone, { path, hunk: 0 }, false);
    const current = this.files();
    const same = current.zone === zone;
    if (gesture.shift && same && current.anchor !== null) {
      const order = this.zoneFiles(zone).map((file) => file.path);
      const [a, b] = [order.indexOf(current.anchor), order.indexOf(path)].sort((x, y) => x - y);
      if (a >= 0) {
        this.files.set({ zone, paths: new Set(order.slice(a, b + 1)), anchor: current.anchor });
        this.publishFiles();
        return;
      }
    }
    if (gesture.ctrl && same) {
      const paths = new Set(current.paths);
      if (paths.has(path)) paths.delete(path);
      else paths.add(path);
      this.files.set({ zone, paths, anchor: path });
      this.publishFiles();
      return;
    }
    this.files.set({ zone, paths: new Set([path]), anchor: path });
    this.publishFiles();
  }

  /**
   * The files a file's context menu acts on (`${file}` / `${files}`, spec
   * §16.3): the zone's selected files in list order when it opened on one of
   * them; otherwise that file, which becomes the selection.
   */
  menuFiles(zone: Zone, path: string): string[] {
    const picked = this.files();
    if (picked.zone === zone && picked.paths.has(path)) {
      return this.zoneFiles(zone)
        .map((file) => file.path)
        .filter((p) => picked.paths.has(p));
    }
    this.files.set({ zone, paths: new Set([path]), anchor: path });
    this.focusHunk(zone, { path, hunk: 0 }, false);
    this.publishFiles();
    return [path];
  }

  /**
   * Mouse down in the gutter: one line, or Shift extends from the anchor.
   * `side` is the split gutter pressed, `null` in the unified view.
   */
  pressLine(
    zone: Zone,
    file: ZoneFile,
    at: LinePoint,
    shift: boolean,
    side: LineSide | null = null,
  ): void {
    this.focusHunk(zone, { path: file.path, hunk: at.hunk });
    this.caret = at;
    this.currentSelection.set({ kind: 'files', files: [file.path], sha: null }, zone);
    // Refreshes wait until the drag ends (spec §23.5).
    this.releaseDrag ??= this.sync.hold();
    this.lines.set(
      shift ? extendLines(this.lines(), zone, file, at, side) : pickLine(zone, file, at, side),
    );
  }

  /**
   * The pointer drags over a line with the button down. The drag stays in
   * its file, in the view it started in.
   */
  dragLine(zone: Zone, file: ZoneFile, at: LinePoint): void {
    const selection = this.lines();
    if (!selection || selection.zone !== zone || selection.path !== file.path) return;
    this.caret = at;
    this.lines.set(extendLines(selection, zone, file, at, selection.side));
  }

  /** The pointer came up: the gutter drag is over. */
  endDrag(): void {
    this.releaseDrag?.();
    this.releaseDrag = null;
  }

  clearLines(): void {
    this.lines.set(null);
    this.caret = null;
  }

  /** Pane keys (§16.6). The view calls this only when the pane, rather than
   * a text field or a modal, owns focus. No discard binding exists. */
  key(key: string, shift = false): boolean {
    const zone = this.activeZone();
    if (key === 'Escape') {
      this.clearLines();
      return true;
    }
    if (key === 'Tab') {
      const next = zone === 'unstaged' ? 'staged' : 'unstaged';
      // Tab skips a hidden zone; with one shown zone it does nothing (spec §16.6).
      if (!this.shown()[next]) return true;
      this.activeZone.set(next);
      this.open.update((open) => ({ ...open, [next]: true }));
      if (!this.focused()[next]) this.focusHunk(next, this.hunkOrder(next)[0] ?? null);
      return true;
    }
    if (shift && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      this.collapse.setAll(this.allFiles(), key === 'ArrowLeft');
      return true;
    }
    if (shift && (key === 'ArrowDown' || key === 'ArrowUp')) {
      this.extendByLine(key === 'ArrowDown' ? 1 : -1);
      return true;
    }
    // Hunk keys act only on an expanded zone (spec §16.6).
    if (!this.expanded()[zone]) return false;
    if (['ArrowDown', 'ArrowUp', 'j', 'J', 'k', 'K'].includes(key)) {
      const order = this.hunkOrder(zone);
      const focused = this.focused()[zone];
      const index = order.findIndex(
        (row) => row.path === focused?.path && row.hunk === focused.hunk,
      );
      const delta = ['ArrowDown', 'j', 'J'].includes(key) ? 1 : -1;
      const at =
        index < 0
          ? delta > 0
            ? 0
            : order.length - 1
          : Math.max(0, Math.min(order.length - 1, index + delta));
      this.focusHunk(zone, order[at] ?? null);
      this.clearLines();
      return true;
    }
    const focused = this.focused()[zone] ?? this.hunkOrder(zone)[0];
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      if (focused) {
        this.focusHunk(zone, focused, false);
        this.collapse.setCollapsed(focused.path, key === 'ArrowLeft');
      }
      return true;
    }
    if (key === ' ') {
      void this.moveFocused();
      return true;
    }
    return false;
  }

  /** Space uses all picked lines in their file, otherwise the focused hunk;
   * binary and mode-only files move whole. */
  async moveFocused(): Promise<void> {
    const zone = this.activeZone();
    if (this.runs.active() || !this.expanded()[zone]) return;
    const lines = this.lines();
    const focus =
      lines?.zone === zone
        ? { path: lines.path, hunk: lines.anchor.hunk }
        : (this.focused()[zone] ?? this.hunkOrder(zone)[0]);
    const file = this.zoneFiles(zone).find((file) => file.path === focus?.path);
    if (!focus || !file) return;
    if (file.binary || !file.hunks.length) await this.moveFile(zone, file);
    else await this.moveHunk(zone, file, focus.hunk);
  }

  focusHunk(zone: Zone, focus: HunkFocus | null, expand = true): void {
    this.activeZone.set(zone);
    this.focused.update((current) => ({ ...current, [zone]: focus }));
    if (focus && expand) this.collapse.setCollapsed(focus.path, false);
  }

  private hunkOrder(zone: Zone): HunkFocus[] {
    return this.zoneFiles(zone).flatMap((file) =>
      file.hunks.length
        ? file.hunks.map((_, hunk) => ({ path: file.path, hunk }))
        : [{ path: file.path, hunk: 0 }],
    );
  }

  private extendByLine(delta: number): void {
    const zone = this.activeZone();
    const focus = this.focused()[zone] ?? this.hunkOrder(zone)[0];
    const file = this.zoneFiles(zone).find((file) => file.path === focus?.path);
    if (!focus || !file || file.binary) return;
    const points = file.hunks.flatMap((hunk, h) =>
      hunk.lines.flatMap((line, l) => (line.kind === 'context' ? [] : [{ hunk: h, line: l }])),
    );
    if (!points.length) return;
    const selection = this.lines();
    const same = selection?.zone === zone && selection.path === file.path;
    const index =
      same && this.caret
        ? points.findIndex((at) => at.hunk === this.caret!.hunk && at.line === this.caret!.line)
        : -1;
    const at =
      points[
        index < 0
          ? Math.max(
              0,
              points.findIndex((at) => at.hunk === focus.hunk),
            )
          : Math.max(0, Math.min(points.length - 1, index + delta))
      ];
    this.lines.set(same ? extendLines(selection, zone, file, at) : pickLine(zone, file, at));
    this.caret = at;
    this.focusHunk(zone, { path: file.path, hunk: at.hunk });
    this.currentSelection.set({ kind: 'files', files: [file.path], sha: null }, zone);
  }

  private publishFiles(): void {
    const picked = this.files();
    const files = this.zoneFiles(picked.zone)
      .map((file) => file.path)
      .filter((path) => picked.paths.has(path));
    this.currentSelection.set(
      files.length ? { kind: 'files', files, sha: null } : { kind: 'nothing' },
      picked.zone,
    );
  }

  /** Whether the hunk button reads "lines" rather than "hunk". */
  hunkHasLines(zone: Zone, path: string, hunk: number): boolean {
    return hasLinesIn(this.lines(), zone, path, hunk);
  }

  /**
   * Stage file / Unstage file: acts on every selected file of the zone when
   * this one is among them, else on this one.
   */
  moveFile(zone: Zone, file: ZoneFile): Promise<boolean> {
    const targets = this.fileTargets(zone, file);
    if (zone === 'unstaged') {
      const paths = targets.map((f) => f.path);
      return this.write('Stage file', 'git add', () => this.commands.stageFiles(paths), {
        zone,
        paths: new Set(paths),
      });
    }
    // A staged rename unstages from both of its paths.
    const paths = targets.flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path]));
    return this.write(
      'Unstage file',
      'git restore --staged',
      () => this.commands.unstageFiles(paths),
      { zone, paths: new Set(targets.map((f) => f.path)) },
    );
  }

  /**
   * Stage hunk / Stage lines (and the Unstage pair): the picked lines of this
   * file when the hunk holds some, else the whole hunk.
   */
  moveHunk(zone: Zone, file: ZoneFile, index: number): Promise<boolean> {
    const { picks, what } = this.hunkPicks(zone, file, index);
    if (zone === 'unstaged') {
      return this.write(`Stage ${what}`, 'git apply --cached', () =>
        this.commands.stageHunks(file.path, file.untracked, picks),
      );
    }
    return this.write(`Unstage ${what}`, 'git apply --cached --reverse', () =>
      this.commands.unstageHunks(file.path, file.oldPath, picks),
    );
  }

  /**
   * Discard file, after its two-click confirm (spec §16.4): Unstaged only,
   * on every selected file there when this one is among them. Untracked
   * files go to the Recycle Bin.
   */
  discardFile(file: ZoneFile): Promise<boolean> {
    const paths = this.fileTargets('unstaged', file).map((f) => f.path);
    return this.write('Discard file', 'git restore', () => this.commands.discardFiles(paths));
  }

  /** Discard hunk / Discard lines of an Unstaged file: the reverse patch on the working tree. */
  discardHunk(file: ZoneFile, index: number): Promise<boolean> {
    const { picks, what } = this.hunkPicks('unstaged', file, index);
    return this.write(`Discard ${what}`, 'git apply --reverse', () =>
      this.commands.discardHunks(file.path, file.untracked, picks),
    );
  }

  /**
   * Mark resolved on a conflicted file (spec §24.4): `git add`, refused while
   * conflict markers remain. Resolving the last one says Continue is ready.
   */
  async markResolved(path: string): Promise<void> {
    const ok = await this.write('Mark resolved', `git add -- ${path}`, () =>
      this.commands.markResolved(path),
    );
    if (ok && this.changes()?.conflicted.length === 0) this.runs.notify('Continue is ready');
  }

  /** Open file on a conflicted file: its default app, like `builtin.open-file`. */
  async openFile(path: string): Promise<void> {
    try {
      await this.commands.openFile(path);
    } catch (message) {
      this.repos.toast.set(String(message));
    }
  }

  stageAll(): Promise<boolean> {
    return this.write('Stage all', 'git add --all', () => this.commands.stageAll(), {
      zone: 'unstaged',
      paths: new Set(this.zoneFiles('unstaged').map((file) => file.path)),
    });
  }

  unstageAll(): Promise<boolean> {
    return this.write('Unstage all', 'git reset', () => this.commands.unstageAll(), {
      zone: 'staged',
      paths: new Set(this.zoneFiles('staged').map((file) => file.path)),
    });
  }

  /**
   * Queues a write. Whatever happens, the zones reload from disk after it: a
   * refused patch means the file changed since its diff was drawn, and shows
   * as a sticky toast with git's output in the Run log (spec §16.5).
   *
   * A whole-file move (`moving`) shows in the zones at once, before git runs;
   * the reload then puts in what git says.
   */
  private write(
    label: string,
    command: string,
    run: () => Promise<void>,
    moving?: { zone: Zone; paths: ReadonlySet<string> },
  ): Promise<boolean> {
    // The watcher events the write causes are dropped; its own reload below
    // is the one refresh (spec §23.5).
    const end = this.sync.suspend();
    // Where focus stood is read before the predicted move takes files away.
    const before = moving ? this.focusBefore() : null;
    const changes = this.changes();
    if (moving && changes) this.setChanges(predictMove(changes, moving.zone, moving.paths));
    const next = this.queue.then(async () => {
      const { zone, focused, index, oldHunk } = before ?? this.focusBefore();
      let ok = true;
      try {
        await run();
      } catch (message) {
        ok = false;
        this.runs.reportWriteFailure(label, command, String(message));
      }
      this.lines.set(null);
      this.caret = null;
      await Promise.all([this.load(), this.repos.refreshCounts()]);
      if (focused && ok) {
        const remaining = this.hunkOrder(zone);
        const sameHunk =
          JSON.stringify(
            this.zoneFiles(zone).find((file) => file.path === focused.path)?.hunks[focused.hunk],
          ) === JSON.stringify(oldHunk);
        const at = Math.max(0, Math.min(remaining.length - 1, index + (sameHunk ? 1 : 0)));
        this.focusHunk(zone, remaining[at] ?? null);
      }
      end(null);
      return ok;
    });
    this.queue = next.then(() => undefined);
    return next;
  }

  /** The focused hunk of the active zone, and its place in the zone's hunk order. */
  private focusBefore() {
    const zone = this.activeZone();
    const focused = this.focused()[zone];
    const index = this.hunkOrder(zone).findIndex(
      (row) => row.path === focused?.path && row.hunk === focused.hunk,
    );
    const oldHunk = this.zoneFiles(zone).find((file) => file.path === focused?.path)?.hunks[
      focused?.hunk ?? -1
    ];
    return { zone, focused, index, oldHunk };
  }

  /** The selected files of the zone when `file` is among them, else `file`. */
  private fileTargets(zone: Zone, file: ZoneFile): ZoneFile[] {
    const picked = this.files();
    return picked.zone === zone && picked.paths.has(file.path)
      ? this.zoneFiles(zone).filter((f) => picked.paths.has(f.path))
      : [file];
  }

  /** The picked lines of this file when the hunk holds some, else the whole hunk. */
  private hunkPicks(
    zone: Zone,
    file: ZoneFile,
    index: number,
  ): { picks: HunkPick[]; what: 'lines' | 'hunk' } {
    const selection = this.lines();
    if (selection !== null && this.hunkHasLines(zone, file.path, index)) {
      return { picks: linePicks(file, selection), what: 'lines' };
    }
    return { picks: [{ index, hunk: file.hunks[index], lines: null }], what: 'hunk' };
  }

  private zoneFiles(zone: Zone): ZoneFile[] {
    return this.changes()?.[zone] ?? [];
  }

  /**
   * Drops picked files that left their zone, and picked lines whose file
   * left or whose diff changed (spec §23.4).
   */
  private dropMissing(before: WorkingDirChanges | null, changes: WorkingDirChanges): void {
    const source = this.currentSelection.source();
    const current = this.currentSelection.snapshot();
    if ((source === 'unstaged' || source === 'staged') && current.kind === 'files') {
      const paths = new Set(changes[source].map((file) => file.path));
      const kept = current.files.filter((path) => paths.has(path));
      this.currentSelection.set(
        kept.length ? { ...current, files: kept } : { kind: 'nothing' },
        source,
      );
    }
    const focused = this.focused();
    const next = { ...focused };
    for (const zone of ['unstaged', 'staged'] as const) {
      const focus = focused[zone];
      if (!focus) continue;
      const file = changes[zone].find((file) => file.path === focus.path);
      next[zone] = file
        ? { ...focus, hunk: Math.min(focus.hunk, Math.max(0, file.hunks.length - 1)) }
        : (this.hunkOrder(zone)[0] ?? null);
    }
    this.focused.set(next);
    const files = this.files();
    const present = new Set(changes[files.zone].map((file) => file.path));
    const kept = [...files.paths].filter((path) => present.has(path));
    if (kept.length !== files.paths.size) this.files.set({ ...files, paths: new Set(kept) });
    const lines = this.lines();
    if (lines) {
      const find = (zones: WorkingDirChanges | null) =>
        zones?.[lines.zone].find((file) => file.path === lines.path);
      const now = find(changes);
      if (!now || JSON.stringify(now.hunks) !== JSON.stringify(find(before)?.hunks)) {
        this.lines.set(null);
      }
    }
  }
}
