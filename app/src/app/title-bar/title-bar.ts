import { Component, computed, inject, input, output } from '@angular/core';

import { BranchTreeStore } from '../branch-tree/branch-tree-store';
import { Commands } from '../commands/commands';
import { Icon } from '../icon/icon';
import { RepoStore } from '../repo-store';
import { RepoSwitcher } from '../switchers/repo-switcher';
import { Theme } from '../theme';

/**
 * The custom title bar (spec §12): the branch tree toggle (with a repo open,
 * left of the logo so it never moves), the app icon, the repo switcher, then
 * the theme toggle and the window buttons. Empty space drags the window.
 */
@Component({
  selector: 'app-title-bar',
  imports: [Icon, RepoSwitcher],
  host: { 'data-ui': 'title-bar' },
  template: `
    <header class="bar" data-tauri-drag-region>
      @if (switchers() && repos.repo()) {
        <button
          class="tree-toggle"
          type="button"
          data-ui="branch-tree-toggle"
          [attr.aria-label]="treeToggleLabel()"
          [title]="treeToggleLabel() + ' (Ctrl+B)'"
          (click)="tree.toggleShown()"
        >
          <app-icon [name]="tree.shown() ? 'panel-left-close' : 'panel-left-open'" />
        </button>
      }
      <img class="icon" src="icon.svg" width="16" height="16" alt="" />
      @if (switchers()) {
        <app-repo-switcher />
      } @else {
        <span class="title" data-tauri-drag-region>Citadelle</span>
      }
      <span class="fill" data-tauri-drag-region></span>
      <button
        class="theme"
        type="button"
        [attr.aria-label]="theme() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'"
        [title]="theme() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'"
        (click)="toggleTheme.emit()"
      >
        <app-icon [name]="theme() === 'dark' ? 'moon' : 'sun'" />
      </button>
      <div class="window-buttons">
        <button type="button" aria-label="Minimize" (click)="commands.minimizeWindow()">
          <app-icon name="minus" />
        </button>
        <button type="button" aria-label="Maximize" (click)="commands.toggleMaximizeWindow()">
          <app-icon name="square" />
        </button>
        <button class="close" type="button" aria-label="Close" (click)="commands.closeWindow()">
          <app-icon name="x" />
        </button>
      </div>
    </header>
  `,
  styles: `
    .bar {
      display: flex;
      align-items: center;
      gap: 8px;
      height: 36px;
      padding-left: 12px;
      user-select: none;
    }
    .icon {
      flex: none;
    }
    .title {
      font-family: var(--head);
      font-size: 14px;
    }
    .fill {
      flex: 1;
      align-self: stretch;
    }
    .window-buttons {
      display: flex;
      align-self: stretch;
    }
    .window-buttons button {
      display: grid;
      place-items: center;
      width: 46px;
      border: 0;
      background: transparent;
      color: var(--text);
      cursor: pointer;
    }
    .window-buttons button:hover {
      background: var(--panel2);
    }
    .window-buttons .close:hover {
      background: #c42b1c;
      color: #fff;
    }
    .bar:has(.tree-toggle) {
      padding-left: 4px;
    }
    .theme,
    .tree-toggle {
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border: 0;
      border-radius: var(--radius);
      background: transparent;
      color: var(--text);
      cursor: pointer;
    }
    .theme:hover,
    .tree-toggle:hover {
      background: var(--panel2);
    }
    .window-buttons app-icon {
      width: 14px;
      height: 14px;
    }
  `,
})
export class TitleBar {
  protected readonly commands = inject(Commands);
  protected readonly tree = inject(BranchTreeStore);
  protected readonly repos = inject(RepoStore);
  protected readonly treeToggleLabel = computed(() =>
    this.tree.shown() ? 'Hide branch tree' : 'Show branch tree',
  );
  /** The repo switcher shows once git checks out (spec §3, §18). */
  readonly switchers = input(false);
  readonly theme = input<Theme>('dark');
  readonly toggleTheme = output();
}
