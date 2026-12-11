import { signal } from '@angular/core';

import { BranchTreeState, Commands, DEFAULT_TREE_STATE } from '../commands/commands';

/**
 * The open repo's branch tree state, as app state keeps it (spec §19.1):
 * the branch tree changes it, and its pins and visibility choices resolve
 * the history scope.
 */
export class SavedTreeState {
  readonly value = signal<BranchTreeState>(DEFAULT_TREE_STATE);
  /** The fresh repo's read; the first scope waits for it. */
  private read: Promise<BranchTreeState> = Promise.resolve(DEFAULT_TREE_STATE);
  /** The saves, in order; a read waits for them. */
  private saves: Promise<void> = Promise.resolve();

  constructor(
    private readonly commands: Commands,
    private readonly fail: (message: string) => void,
  ) {}

  /** Reads `root`'s state after the pending saves; `current` false drops a late answer. */
  load(root: string, current: () => boolean): void {
    this.read = this.saves.then(() => this.commands.loadBranchTreeState(root));
    void this.read
      .then((state) => {
        if (current()) this.value.set(state);
      })
      .catch(() => undefined);
  }

  /** The last `load`'s state, once read. */
  loaded(): Promise<BranchTreeState> {
    return this.read;
  }

  /** Saves the state as it is now for `root`, after the saves before it. */
  save(root: string): void {
    const value = structuredClone(this.value());
    this.saves = this.saves
      .then(() => this.commands.saveBranchTreeState(root, value))
      .catch((error) => this.fail(String(error)));
  }
}
