import { Service, WritableSignal, signal } from '@angular/core';

import { FileDiff, Zone } from '../commands/commands';

/** A file with more changed lines than this starts collapsed (spec §15). */
export const LARGE_DIFF_LINES = 500;

/** What collapse all needs to know of a file. */
export type CollapsibleFile = Pick<FileDiff, 'path' | 'added' | 'removed' | 'binary'>;

/**
 * Where a file card sits: a zone of the changes pane (spec §16), or `null`
 * for commit details. The Conflicted group counts as Unstaged.
 */
export type CollapseZone = Zone | null;

/** The key of a path's choice: a split file shows in both zones (spec §16). */
function key(path: string, zone: CollapseZone): string {
  return `${zone ?? 'commit'}\0${path}`;
}

/**
 * Which file diffs are collapsed to their header (spec §15). The choice is
 * kept per zone and file path until the app closes, so it holds across
 * commits and refreshes. Read and change it through `in(zone)`.
 */
@Service()
export class DiffCollapse {
  /** A signal, so views reading `isCollapsed` follow a change. */
  private readonly chosen = signal<ReadonlyMap<string, boolean>>(new Map());

  /** The choices of one zone, or of commit details for `null`. */
  in(zone: CollapseZone): ZoneCollapse {
    return new ZoneCollapse(this.chosen, zone);
  }
}

/** The collapse choices of one zone (or of commit details): see `DiffCollapse`. */
export class ZoneCollapse {
  constructor(
    private readonly chosen: WritableSignal<ReadonlyMap<string, boolean>>,
    private readonly zone: CollapseZone,
  ) {}

  /**
   * The user's choice for this path, else the default: Staged files start
   * collapsed, others only when the diff is large.
   */
  isCollapsed(file: Pick<FileDiff, 'path' | 'added' | 'removed'>): boolean {
    return (
      this.chosen().get(key(file.path, this.zone)) ??
      (this.zone === 'staged' || file.added + file.removed > LARGE_DIFF_LINES)
    );
  }

  setCollapsed(path: string, collapsed: boolean): void {
    this.chosen.update((chosen) => new Map(chosen).set(key(path, this.zone), collapsed));
  }

  /**
   * Whether the collapse all toggle reads "Expand all": no listed file is
   * expanded. Binary files don't count, having no diff to collapse.
   */
  allCollapsed(files: readonly CollapsibleFile[]): boolean {
    return !files.some((file) => !file.binary && !this.isCollapsed(file));
  }

  /** Whether no listed file is collapsed. Binary files don't count. */
  allExpanded(files: readonly CollapsibleFile[]): boolean {
    return !files.some((file) => !file.binary && this.isCollapsed(file));
  }

  /**
   * Collapse all / Expand all: one-shot, it sets the choice of every file
   * listed now, large ones included. Files listed later follow the default.
   */
  setAll(files: readonly CollapsibleFile[], collapsed: boolean): void {
    this.chosen.update((chosen) => {
      const next = new Map(chosen);
      for (const file of files) if (!file.binary) next.set(key(file.path, this.zone), collapsed);
      return next;
    });
  }

  /** The toggle's press: Collapse all while any file is expanded, else Expand all. */
  toggleAll(files: readonly CollapsibleFile[]): void {
    this.setAll(files, !this.allCollapsed(files));
  }
}
