import { Service, signal } from '@angular/core';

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
 * commits and refreshes.
 */
@Service()
export class DiffCollapse {
  /** A signal, so views reading `isCollapsed` follow a change. */
  private readonly chosen = signal<ReadonlyMap<string, boolean>>(new Map());

  /**
   * The user's choice for this path in this zone, else the default: Staged
   * files start collapsed, others only when the diff is large.
   */
  isCollapsed(
    file: Pick<FileDiff, 'path' | 'added' | 'removed'>,
    zone: CollapseZone = null,
  ): boolean {
    return (
      this.chosen().get(key(file.path, zone)) ??
      (zone === 'staged' || file.added + file.removed > LARGE_DIFF_LINES)
    );
  }

  setCollapsed(path: string, collapsed: boolean, zone: CollapseZone = null): void {
    this.chosen.update((chosen) => new Map(chosen).set(key(path, zone), collapsed));
  }

  /**
   * Whether the collapse all toggle reads "Expand all": no listed file is
   * expanded. Binary files don't count, having no diff to collapse.
   */
  allCollapsed(files: readonly CollapsibleFile[], zone: CollapseZone = null): boolean {
    return !files.some((file) => !file.binary && !this.isCollapsed(file, zone));
  }

  /**
   * Collapse all / Expand all: one-shot, it sets the choice of every file
   * listed now, large ones included. Files listed later follow the default.
   */
  setAll(files: readonly CollapsibleFile[], collapsed: boolean, zone: CollapseZone = null): void {
    this.chosen.update((chosen) => {
      const next = new Map(chosen);
      for (const file of files) if (!file.binary) next.set(key(file.path, zone), collapsed);
      return next;
    });
  }

  /** The toggle's press: Collapse all while any file is expanded, else Expand all. */
  toggleAll(files: readonly CollapsibleFile[], zone: CollapseZone = null): void {
    this.setAll(files, !this.allCollapsed(files, zone), zone);
  }
}
