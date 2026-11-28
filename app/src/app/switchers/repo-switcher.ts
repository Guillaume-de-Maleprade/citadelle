import { Component, ElementRef, afterNextRender, inject, input } from '@angular/core';

import { Icon } from '../icon/icon';
import { RepoPicker, RepoSwitcherStore } from './repo-switcher-store';
import { Tooltip } from '../tooltip/tooltip';

/** A path's last folder: the name a repo shows under. */
export function folderName(path: string): string {
  return path.split('/').filter(Boolean).at(-1) ?? path;
}

/**
 * The repo switcher's list (spec §18.2): a filter, the recent repos with no
 * tab (missing ones greyed, with Remove) and Open folder…. The empty tab
 * shows it in its middle; Ctrl+O shows it as a popup.
 */
@Component({
  selector: 'app-repo-picker',
  imports: [Icon, Tooltip],
  host: { 'data-ui': 'repo-switcher' },
  template: `
    <input
      class="filter"
      type="text"
      placeholder="Filter recent repos"
      aria-label="Filter recent repos"
      spellcheck="false"
      [value]="picker().query()"
      (input)="picker().setQuery($any($event.target).value)"
      (keydown.arrowdown)="$event.preventDefault(); picker().move(1)"
      (keydown.arrowup)="$event.preventDefault(); picker().move(-1)"
      (keydown.enter)="picker().enter()"
    />
    <div class="list" role="listbox" aria-label="Recent repos">
      @for (recent of picker().items(); track recent.path; let i = $index) {
        <div
          class="row"
          role="option"
          [class.active]="i === picker().active()"
          [class.greyed]="recent.missing"
          [attr.aria-selected]="i === picker().active()"
          [attr.aria-disabled]="recent.missing"
          [appTooltip]="recent.path"
          (pointerenter)="picker().active.set(i)"
          (click)="picker().choose(recent)"
        >
          <app-icon name="folder-git-2" />
          <span class="label">
            {{ folderName(recent.path) }}
            <span class="sub">{{ recent.path }}</span>
          </span>
          @if (recent.missing) {
            <span class="sub">Missing</span>
            <button
              class="link"
              type="button"
              (click)="$event.stopPropagation(); picker().remove(recent.path)"
            >
              Remove
            </button>
          }
        </div>
      } @empty {
        <div class="note">
          {{ picker().query() ? 'No matching repo' : 'No other recent repos' }}
        </div>
      }
    </div>
    <div class="separator" role="separator"></div>
    <button class="row" type="button" (click)="picker().openFolder()">
      <app-icon name="file" />
      <span class="label">Open folder…</span>
    </button>
  `,
  styleUrl: './switcher.css',
})
export class RepoPickerView {
  readonly picker = input.required<RepoPicker>();
  protected readonly folderName = folderName;

  constructor() {
    // The filter takes the keys as soon as the list shows.
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    afterNextRender(() =>
      host.querySelector<HTMLInputElement>('.filter')?.focus({ preventScroll: true }),
    );
  }
}

/** The Ctrl+O popup over the shown tab: the pick opens in a new tab (`docs/spec/tabs.md`). */
@Component({
  selector: 'app-repo-switcher',
  imports: [RepoPickerView],
  template: `
    @if (store.isOpen()) {
      <div class="backdrop" (pointerdown)="store.close()"></div>
      <app-repo-picker
        class="popup"
        [picker]="store.picker"
        (keydown.escape)="$event.preventDefault(); store.close()"
      />
    }
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 14;
    }
    .popup {
      position: fixed;
      top: 80px;
      left: 50%;
      z-index: 15;
      width: 420px;
      max-height: min(420px, 70vh);
      transform: translateX(-50%);
      padding: 6px;
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      background: var(--panel);
      box-shadow: var(--shadow);
    }
  `,
})
export class RepoSwitcher {
  protected readonly store = inject(RepoSwitcherStore);
}
