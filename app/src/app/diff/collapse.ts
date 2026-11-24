import { Service, signal } from '@angular/core';

import { FileDiff } from '../commands/commands';

/** A file with more changed lines than this starts collapsed (spec §15). */
export const LARGE_DIFF_LINES = 500;

/** What collapse all needs to know of a file. */
export type CollapsibleFile = Pick<FileDiff, 'path' | 'added' | 'removed' | 'binary'>;

/**
 * Which file diffs are collapsed behind "Show diff" (spec §15). The choice is
 * kept per file path until the app closes, so it holds across commits and,
 * later, the zones (§16), which share the diff rendering.
 */
@Service()
export class DiffCollapse {
  /** A signal, so views reading `isCollapsed` follow a change. */
  private readonly chosen = signal<ReadonlyMap<string, boolean>>(new Map());

  /** The user's choice for this path, else collapsed when the diff is large. */
  isCollapsed(file: Pick<FileDiff, 'path' | 'added' | 'removed'>): boolean {
    return this.chosen().get(file.path) ?? file.added + file.removed > LARGE_DIFF_LINES;
  }

  setCollapsed(path: string, collapsed: boolean): void {
    this.chosen.update((chosen) => new Map(chosen).set(path, collapsed));
  }

  /**
   * Whether the collapse all toggle reads "Expand all": no listed file is
   * expanded. Binary files don't count, having no diff to collapse.
   */
  allCollapsed(files: readonly CollapsibleFile[]): boolean {
    return !files.some((file) => !file.binary && !this.isCollapsed(file));
  }

  /**
   * Collapse all / Expand all: one-shot, it sets the choice of every file
   * listed now, large ones included. Files listed later follow the default.
   */
  setAll(files: readonly CollapsibleFile[], collapsed: boolean): void {
    this.chosen.update((chosen) => {
      const next = new Map(chosen);
      for (const file of files) if (!file.binary) next.set(file.path, collapsed);
      return next;
    });
  }

  /** The toggle's press: Collapse all while any file is expanded, else Expand all. */
  toggleAll(files: readonly CollapsibleFile[]): void {
    this.setAll(files, !this.allCollapsed(files));
  }
}
