import { Component, ElementRef, afterRenderEffect, inject } from '@angular/core';

import { Icon } from '../icon/icon';
import { MenuStore } from '../menus/menu-store';
import { BranchSwitcherStore } from './branch-switcher-store';

/**
 * The top bar's branch switcher (spec §18.1): the current branch with the
 * branch icon, or "Detached at `a1b2c3d`"; its list checks a branch out on
 * Enter or a click, and a row's context menu shows the `branch` actions.
 */
@Component({
  selector: 'app-branch-switcher',
  imports: [Icon],
  host: { 'data-ui': 'branch-switcher', '(document:pointerdown)': 'onPointerDown($event)' },
  template: `
    @if (store.label(); as label) {
      <button
        class="trigger"
        type="button"
        title="Switch branch (Ctrl+Shift+B)"
        aria-haspopup="listbox"
        [attr.aria-expanded]="store.isOpen()"
        [class.open]="store.isOpen()"
        [class.operation]="store.operation() !== null"
        (click)="store.toggle()"
      >
        <app-icon
          [name]="
            store.operation()?.kind === 'rebase'
              ? 'rebase'
              : store.operation()
                ? 'merge'
                : store.detached()
                  ? 'commit'
                  : 'branch'
          "
        />
        <span class="name">
          @if (store.operationLabel(); as segments) {
            @for (segment of segments; track $index) {
              @if (segment.code) {
                <code>{{ segment.text }}</code>
              } @else {
                {{ segment.text }}
              }
            }
          } @else {
            {{ label }}
          }
        </span>
        <app-icon class="caret" name="chevron" />
      </button>
    }
    @if (store.isOpen()) {
      <div class="dropdown">
        <input
          class="filter"
          type="text"
          placeholder="Filter branches"
          aria-label="Filter branches"
          spellcheck="false"
          [value]="store.query()"
          (input)="store.setQuery($any($event.target).value)"
          (keydown.arrowdown)="$event.preventDefault(); store.move(1)"
          (keydown.arrowup)="$event.preventDefault(); store.move(-1)"
          (keydown.enter)="store.enter()"
          (keydown.escape)="$event.preventDefault(); store.close()"
        />
        @if (store.lockReason(); as reason) {
          <p class="operation-lock">{{ reason }}</p>
        }
        <div class="list" role="listbox" aria-label="Local branches">
          @for (branch of store.items(); track branch; let i = $index) {
            <button
              class="row"
              type="button"
              role="option"
              [class.active]="i === store.active()"
              [attr.aria-selected]="i === store.active()"
              [attr.aria-current]="branch === store.current()"
              [disabled]="store.checkoutBlocked()"
              [title]="store.lockReason() ?? branch"
              (pointerenter)="store.active.set(i)"
              (click)="store.checkout(branch)"
              (contextmenu)="onRowMenu($event, branch)"
            >
              <app-icon name="branch" />
              <span class="label">{{ branch }}</span>
              @if (branch === store.current()) {
                <app-icon class="mark" name="check" />
              }
            </button>
          } @empty {
            <div class="note">{{ store.query() ? 'No matching branch' : 'No local branches' }}</div>
          }
        </div>
      </div>
    }
  `,
  styleUrl: './switcher.css',
  styles: `
    .trigger.operation {
      color: var(--warn);
      background: var(--warn-soft);
    }
    .operation-lock {
      color: var(--warn);
      margin: 6px 10px;
    }
    .name code {
      padding: 0 4px;
      border-radius: 4px;
      background: var(--panel2);
    }
  `,
})
export class BranchSwitcher {
  protected readonly store = inject(BranchSwitcherStore);
  private readonly menus = inject(MenuStore);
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

  /** A branch row's menu: the `branch` place, `${branch}` the row (spec §18.1). */
  protected onRowMenu(event: MouseEvent, branch: string): void {
    event.preventDefault();
    this.store.close();
    void this.menus.open({ x: event.clientX, y: event.clientY }, 'branch', {
      kind: 'branch',
      branch,
    });
  }
}
