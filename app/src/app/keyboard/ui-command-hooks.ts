import { Service, signal } from '@angular/core';
import type { UiCommand } from './ui-commands';

/** Leaf integration boundary: operation/dialog stores can contribute here
 * without depending on the dispatcher, commit box, zones or palette. */
@Service()
export class UiCommandHooks {
  readonly dialog = signal<'actions' | null>(null);
  readonly operationCommands = signal<UiCommand[]>([]);
  /** Opens the palette on its branch picker; the palette fills it in. */
  showBranches: () => Promise<void> = () => Promise.resolve();
  /** Opens the palette on its worktree picker, for Remove worktree…. */
  showWorktrees: () => Promise<void> = () => Promise.resolve();
  closeDialog(): void {
    this.dialog.set(null);
  }
}
