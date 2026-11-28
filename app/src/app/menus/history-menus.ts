import { Service, inject } from '@angular/core';

import { BranchTreeStore } from '../branch-tree/branch-tree-store';
import { RefChip } from '../commands/commands';
import { Row, WORKING_DIR, rightClick } from '../history-list/history-selection';
import { RepoStore } from '../repo-store';
import { selectionOf } from '../runs/run-store';
import { MenuStore } from './menu-store';
import { switchToEntries } from './switch-to';

/** Where a right-click happened, in window pixels. */
const at = (event: MouseEvent) => ({ x: event.clientX, y: event.clientY });

/** The context menus of the history list and the commit details (spec §20). */
@Service()
export class HistoryMenus {
  private readonly store = inject(RepoStore);
  private readonly menus = inject(MenuStore);
  private readonly tree = inject(BranchTreeStore);

  /**
   * A history row's menu: `working` on the working-directory row, else
   * `commit` for the selected commits (a row outside them is selected
   * first), `${shas}` oldest first. One commit selected: Switch to its
   * branches first (#135).
   */
  row(event: MouseEvent, row: Row): void {
    const selection = rightClick(this.store.selection(), row);
    void this.store.select(selection);
    if (row === WORKING_DIR) return void this.menus.open(at(event), 'working', { kind: 'nothing' });
    const refs = selection.rows.size === 1 ? (this.store.commits()[row]?.refs ?? []) : [];
    const entries = switchToEntries(
      refs,
      (ref) => void this.tree.checkoutRef(ref),
      () => this.tree.checkoutReason(),
    );
    void this.menus.open(at(event), 'commit', selectionOf(this.store.selectedShas()), entries);
  }

  /**
   * A ref chip's menu: a branch (local, or remote by its full name) opens
   * the `branch` place with `${branch}` the branch right-clicked; a tag opens
   * the `commit` place for its commit (spec §6.2, §19.4).
   */
  ref(event: MouseEvent, ref: RefChip, row: Row | null): void {
    const sha = row === null ? this.store.details()?.sha : this.store.commits()[row]?.sha;
    if (row !== null) void this.store.select(rightClick(this.store.selection(), row));
    if (ref.kind === 'tag') {
      if (sha) void this.menus.open(at(event), 'commit', { kind: 'commits', shas: [sha] });
    } else {
      void this.menus.open(at(event), 'branch', { kind: 'branch', branch: ref.name });
    }
  }

  /** The commit details' `commit` menu, for the commit shown. */
  details(event: MouseEvent): void {
    const sha = this.store.details()?.sha;
    if (sha) void this.menus.open(at(event), 'commit', { kind: 'commits', shas: [sha] });
  }

  /** A commit file's `file` menu, `${sha}` filled with the commit shown (spec §15). */
  detailsFile(event: MouseEvent, path: string): void {
    const sha = this.store.details()?.sha ?? null;
    void this.menus.open(at(event), 'file', { kind: 'files', files: [path], sha });
  }
}
