import { Service, effect, inject, signal, untracked } from '@angular/core';

import { Commands, HunkPick, WorkingDirChanges, Zone, ZoneFile } from '../commands/commands';
import { RepoStore } from '../repo-store';
import { RunStore } from '../runs/run-store';
import {
  LineSelection,
  LinePoint,
  extendLines,
  hasLinesIn,
  linePicks,
  pickLine,
} from './line-selection';

/** The files picked by clicking their headers, in one zone (spec §16.3). */
export interface FileSelection {
  zone: Zone;
  paths: ReadonlySet<string>;
  /** Where a Shift-click range starts. */
  anchor: string | null;
}

const NO_FILES: FileSelection = { zone: 'unstaged', paths: new Set(), anchor: null };

/**
 * The working-directory changes pane's state (spec §16): both zones, the
 * picked files and lines, and every stage and unstage. Writes queue up in
 * order (spec §3); after each one, the zones and the row counts reload.
 */
@Service()
export class ZonesStore {
  private readonly commands = inject(Commands);
  private readonly repos = inject(RepoStore);
  private readonly runs = inject(RunStore);

  /** Both zones; `null` until read. */
  readonly changes = signal<WorkingDirChanges | null>(null);
  readonly files = signal<FileSelection>(NO_FILES);
  readonly lines = signal<LineSelection | null>(null);

  /** The writes so far, chained so each starts after the one before. */
  private queue: Promise<void> = Promise.resolve();
  /** Bumped on every repo switch, so a late read from the old repo is dropped. */
  private generation = 0;

  constructor() {
    // Switching repo replaces the zones (spec §11).
    effect(() => {
      const repo = this.repos.repo();
      untracked(() => {
        this.generation++;
        this.changes.set(null);
        this.files.set(NO_FILES);
        this.lines.set(null);
        if (repo) void this.load();
      });
    });
  }

  /** Reads both zones from disk. */
  async load(): Promise<void> {
    const generation = this.generation;
    try {
      const changes = await this.commands.workingDirChanges();
      if (generation !== this.generation) return;
      const before = this.changes();
      this.changes.set(changes);
      this.dropMissing(before, changes);
    } catch (message) {
      if (generation === this.generation) this.repos.toast.set(String(message));
    }
  }

  /** Click, Ctrl-click or Shift-click on a file header. */
  clickFile(zone: Zone, path: string, gesture: { ctrl: boolean; shift: boolean }): void {
    const current = this.files();
    const same = current.zone === zone;
    if (gesture.shift && same && current.anchor !== null) {
      const order = this.zoneFiles(zone).map((file) => file.path);
      const [a, b] = [order.indexOf(current.anchor), order.indexOf(path)].sort((x, y) => x - y);
      if (a >= 0) {
        this.files.set({ zone, paths: new Set(order.slice(a, b + 1)), anchor: current.anchor });
        return;
      }
    }
    if (gesture.ctrl && same) {
      const paths = new Set(current.paths);
      if (paths.has(path)) paths.delete(path);
      else paths.add(path);
      this.files.set({ zone, paths, anchor: path });
      return;
    }
    this.files.set({ zone, paths: new Set([path]), anchor: path });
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
    return [path];
  }

  /** Mouse down in the gutter: one line, or Shift extends from the anchor. */
  pressLine(zone: Zone, file: ZoneFile, at: LinePoint, shift: boolean): void {
    this.lines.set(shift ? extendLines(this.lines(), zone, file, at) : pickLine(zone, file, at));
  }

  /** The pointer drags over a line with the button down. */
  dragLine(zone: Zone, file: ZoneFile, at: LinePoint): void {
    if (this.lines()) this.lines.set(extendLines(this.lines(), zone, file, at));
  }

  clearLines(): void {
    this.lines.set(null);
  }

  /** Whether the hunk button reads "lines" rather than "hunk". */
  hunkHasLines(zone: Zone, path: string, hunk: number): boolean {
    return hasLinesIn(this.lines(), zone, path, hunk);
  }

  /**
   * Stage file / Unstage file: acts on every selected file of the zone when
   * this one is among them, else on this one.
   */
  moveFile(zone: Zone, file: ZoneFile): Promise<void> {
    const picked = this.files();
    const targets =
      picked.zone === zone && picked.paths.has(file.path)
        ? this.zoneFiles(zone).filter((f) => picked.paths.has(f.path))
        : [file];
    if (zone === 'unstaged') {
      const paths = targets.map((f) => f.path);
      return this.write('Stage file', 'git add', () => this.commands.stageFiles(paths));
    }
    // A staged rename unstages from both of its paths.
    const paths = targets.flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path]));
    return this.write('Unstage file', 'git restore --staged', () =>
      this.commands.unstageFiles(paths),
    );
  }

  /**
   * Stage hunk / Stage lines (and the Unstage pair): the picked lines of this
   * file when the hunk holds some, else the whole hunk.
   */
  moveHunk(zone: Zone, file: ZoneFile, index: number): Promise<void> {
    const selection = this.lines();
    const lines = selection !== null && this.hunkHasLines(zone, file.path, index);
    const picks: HunkPick[] = lines
      ? linePicks(file, selection)
      : [{ index, hunk: file.hunks[index], lines: null }];
    const what = lines ? 'lines' : 'hunk';
    if (zone === 'unstaged') {
      return this.write(`Stage ${what}`, 'git apply --cached', () =>
        this.commands.stageHunks(file.path, file.untracked, picks),
      );
    }
    return this.write(`Unstage ${what}`, 'git apply --cached --reverse', () =>
      this.commands.unstageHunks(file.path, file.oldPath, picks),
    );
  }

  stageAll(): Promise<void> {
    return this.write('Stage all', 'git add --all', () => this.commands.stageAll());
  }

  unstageAll(): Promise<void> {
    return this.write('Unstage all', 'git reset', () => this.commands.unstageAll());
  }

  /**
   * Queues a write. Whatever happens, the zones reload from disk after it: a
   * refused patch means the file changed since its diff was drawn, and shows
   * as a sticky toast with git's output in the Run log (spec §16.5).
   */
  private write(label: string, command: string, run: () => Promise<void>): Promise<void> {
    const next = this.queue.then(async () => {
      try {
        await run();
      } catch (message) {
        this.runs.reportWriteFailure(label, command, String(message));
      }
      this.lines.set(null);
      await Promise.all([this.load(), this.repos.refreshCounts()]);
    });
    this.queue = next;
    return next;
  }

  private zoneFiles(zone: Zone): ZoneFile[] {
    return this.changes()?.[zone] ?? [];
  }

  /**
   * Drops picked files that left their zone, and picked lines whose file
   * left or whose diff changed (spec §23.4).
   */
  private dropMissing(before: WorkingDirChanges | null, changes: WorkingDirChanges): void {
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
