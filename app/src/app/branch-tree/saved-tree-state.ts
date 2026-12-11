import { signal } from '@angular/core';

import { BranchTreeSnapshot, BranchTreeState, Commands } from '../commands/commands';
import { VisibilityInput } from './branch-visibility';

/**
 * A repo's branch tree state before it is read. Twin of Rust
 * `BranchTreeState::default()` (`citadelle-core/src/branch_tree_state.rs`).
 */
export const DEFAULT_TREE_STATE: BranchTreeState = {
  shown: true,
  width: 260,
  pins: [],
  visibilityRules: {},
};

/**
 * The open repo's branch tree state, as app state keeps it (spec §19.1):
 * the branch tree changes it, and its pins and branch visibility rules resolve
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

  /** What the visibility of `tree`'s refs depends on, with the saved pins and rules. */
  visibilityOf(tree: BranchTreeSnapshot): VisibilityInput {
    const { pins, visibilityRules } = this.value();
    return { ...tree, pins, visibilityRules };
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
