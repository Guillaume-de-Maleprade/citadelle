import { Component, ElementRef, afterRenderEffect, inject } from '@angular/core';

import { Icon } from '../icon/icon';
import { RepoStore } from '../repo-store';
import { RepoSwitcherStore } from './repo-switcher-store';

/** A path's last folder: the name a repo shows under. */
export function folderName(path: string): string {
  return path.split('/').filter(Boolean).at(-1) ?? path;
}

/**
 * The title bar's repo switcher (spec §18.2): the repo folder name; its list
 * holds the recent repos (missing ones greyed, with Remove) and Open folder….
 */
@Component({
  selector: 'app-repo-switcher',
  imports: [Icon],
  host: { 'data-ui': 'repo-switcher', '(document:pointerdown)': 'onPointerDown($event)' },
  template: `
    <button
      class="trigger"
      type="button"
      title="Switch repo (Ctrl+O)"
      aria-haspopup="listbox"
      [attr.aria-expanded]="store.isOpen()"
      [class.open]="store.isOpen()"
      (click)="store.toggle()"
    >
      <span class="name repo">{{ repos.repoName() ?? 'Open a repo' }}</span>
      <app-icon class="caret" name="chevron-down" />
    </button>
    @if (store.isOpen()) {
      <div class="dropdown">
        <input
          class="filter"
          type="text"
          placeholder="Filter recent repos"
          aria-label="Filter recent repos"
          spellcheck="false"
          [value]="store.query()"
          (input)="store.setQuery($any($event.target).value)"
          (keydown.arrowdown)="$event.preventDefault(); store.move(1)"
          (keydown.arrowup)="$event.preventDefault(); store.move(-1)"
          (keydown.enter)="store.enter()"
          (keydown.escape)="$event.preventDefault(); store.close()"
        />
        <div class="list" role="listbox" aria-label="Recent repos">
          @for (recent of store.items(); track recent.path; let i = $index) {
            <div
              class="row"
              role="option"
              [class.active]="i === store.active()"
              [class.greyed]="recent.missing"
              [attr.aria-selected]="i === store.active()"
              [attr.aria-disabled]="recent.missing"
              [title]="recent.path"
              (pointerenter)="store.active.set(i)"
              (click)="store.choose(recent)"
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
                  (click)="$event.stopPropagation(); store.remove(recent.path)"
                >
                  Remove
                </button>
              } @else if (recent.path === repos.repo()?.root) {
                <app-icon class="mark" name="check" />
              }
            </div>
          } @empty {
            <div class="note">{{ store.query() ? 'No matching repo' : 'No recent repos' }}</div>
          }
        </div>
        <div class="separator" role="separator"></div>
        <button class="row" type="button" (click)="store.openFolder()">
          <app-icon name="file" />
          <span class="label">Open folder…</span>
        </button>
      </div>
    }
  `,
  styleUrl: './switcher.css',
  styles: `
    .repo {
      font-family: var(--head);
      font-size: 14px;
    }
  `,
})
export class RepoSwitcher {
  protected readonly store = inject(RepoSwitcherStore);
  protected readonly repos = inject(RepoStore);
  protected readonly folderName = folderName;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    // The filter takes the keys as soon as the list opens.
    afterRenderEffect(() => {
      if (this.store.isOpen()) this.host.querySelector<HTMLInputElement>('.filter')?.focus();
    });
  }

  protected onPointerDown(event: PointerEvent): void {
    if (!this.store.isOpen()) return;
    if (event.target instanceof Node && this.host.contains(event.target)) return;
    this.store.close();
  }
}
