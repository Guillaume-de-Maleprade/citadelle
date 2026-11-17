import { Component, inject, input, output } from '@angular/core';

import { Commands, Theme } from '../commands/commands';

/**
 * The top bar, which is the custom title bar (spec §12): the app icon, the
 * repo name, the theme toggle and the window buttons. Empty space drags the window.
 */
@Component({
  selector: 'app-title-bar',
  template: `
    <header class="bar" data-tauri-drag-region>
      <img class="icon" src="icon.svg" width="16" height="16" alt="" />
      @if (repoName(); as name) {
        <button class="repo" type="button" title="Open a repo" (click)="openFolder.emit()">
          {{ name }}
        </button>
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
        @if (theme() === 'dark') {
          <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
          </svg>
        } @else {
          <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path
              d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
            />
          </svg>
        }
      </button>
      <div class="window-buttons">
        <button type="button" aria-label="Minimize" (click)="commands.minimizeWindow()">
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 5h8" /></svg>
        </button>
        <button type="button" aria-label="Maximize" (click)="commands.toggleMaximizeWindow()">
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <rect x="1.5" y="1.5" width="7" height="7" />
          </svg>
        </button>
        <button class="close" type="button" aria-label="Close" (click)="commands.closeWindow()">
          <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" /></svg>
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
    .title,
    .repo {
      font-family: var(--head);
      font-size: 14px;
    }
    .repo {
      border: 0;
      border-radius: 6px;
      padding: 3px 8px;
      background: transparent;
      color: var(--text);
      cursor: pointer;
    }
    .repo:hover {
      background: var(--panel2);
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
    .theme {
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--text);
      cursor: pointer;
    }
    .theme:hover {
      background: var(--panel2);
    }
    svg.glyph {
      width: 16px;
      height: 16px;
      fill: var(--accent-soft);
      stroke: currentColor;
      stroke-width: 1.6;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .window-buttons svg {
      width: 10px;
      height: 10px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1;
    }
  `,
})
export class TitleBar {
  protected readonly commands = inject(Commands);
  readonly repoName = input<string | null>(null);
  readonly theme = input<Theme>('dark');
  readonly openFolder = output();
  readonly toggleTheme = output();
}
