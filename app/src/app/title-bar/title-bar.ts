import { Component, inject, input, output } from '@angular/core';

import { Commands } from '../commands/commands';
import { Icon } from '../icon/icon';
import { Theme } from '../theme';
import { Tooltip } from '../tooltip/tooltip';
import { SettingsOpener } from '../settings/settings-opener';
import { APP_WINDOW } from '../app-window';

/**
 * The custom title bar (spec §12, `docs/spec/tabs.md`): the app icon, drag
 * space, the Settings gear, the theme toggle and the window buttons. The
 * Settings window shows the same bar, titled Settings. Empty space
 * drags the window; the repo switcher lives in the tabs.
 */
@Component({
  selector: 'app-title-bar',
  imports: [Icon, Tooltip],
  host: { 'data-ui': 'title-bar' },
  template: `
    <header class="bar" data-tauri-drag-region>
      <img class="icon" src="icon.svg" width="16" height="16" alt="" />
      @if (!switchers()) {
        <span class="title" data-tauri-drag-region>{{
          window === 'settings' ? 'Settings' : 'Citadelle'
        }}</span>
      }
      <span class="fill" data-tauri-drag-region></span>
      @if (window === 'main') {
        <button
          class="bar-button"
          type="button"
          aria-label="Settings"
          appTooltip="Settings (Ctrl+,)"
          (click)="settings.open()"
        >
          <app-icon name="settings" />
        </button>
        <button
          class="bar-button"
          type="button"
          [attr.aria-label]="theme() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'"
          [appTooltip]="theme() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'"
          (click)="toggleTheme.emit()"
        >
          <app-icon [name]="theme() === 'dark' ? 'moon' : 'sun'" />
        </button>
      }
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
      font-weight: 600;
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
    .bar-button {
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
    .bar-button:hover {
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
  /** The gear runs Open settings (spec §27). */
  protected readonly settings = inject(SettingsOpener);
  /** The Settings window's bar has its own title, and no gear or theme toggle. */
  protected readonly window = inject(APP_WINDOW);
  /** Git checked out (spec §3): the tabs carry the repo name, so no title. */
  readonly switchers = input(false);
  readonly theme = input<Theme>('dark');
  readonly toggleTheme = output();
}
