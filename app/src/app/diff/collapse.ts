import { Service, signal } from '@angular/core';

import { FileDiff } from '../commands/commands';

/** A file with more changed lines than this starts collapsed (spec §15). */
export const LARGE_DIFF_LINES = 500;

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
}
