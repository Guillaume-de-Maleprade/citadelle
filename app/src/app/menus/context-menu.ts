import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';

import { PlacedAction } from '../commands/commands';
import { Icon } from '../icon/icon';
import { actionIcon, menuSide } from '../icon/action-face';
import { tooltip } from '../runs/run-store';
import { Tooltip } from '../tooltip/tooltip';
import { MenuEntry, MenuStore } from './menu-store';

/** Space kept between the menu and the window edge. */
const EDGE = 8;

/**
 * The context menu showing (spec §20): UI-built entries, then the place's
 * actions; greyed-out ones stay visible, dimmed, with the reason in their
 * tooltip. It closes on a click outside, Esc, scrolling or leaving the window.
 */
@Component({
  selector: 'app-context-menu',
  imports: [Icon, Tooltip, NgTemplateOutlet],
  host: {
    '(document:pointerdown)': 'onPointerDown($event)',
    '(document:scroll)': 'menus.close()',
    '(window:blur)': 'menus.close()',
    '(window:resize)': 'menus.close()',
  },
  template: `
    @if (menus.menu(); as menu) {
      <div
        class="menu"
        role="menu"
        data-ui="context-menu"
        [style.left.px]="position().x"
        [style.top.px]="position().y"
        (contextmenu)="$event.preventDefault()"
      >
        <ng-template #entryView let-entry>
          <button
            class="item"
            type="button"
            role="menuitem"
            (click)="menus.chooseEntry(entry)"
            data-ui="menu-item"
            [attr.data-ui-greyed]="entry.greyed?.() ? '' : null"
            [class.greyed]="!!entry.greyed?.()"
            [attr.aria-disabled]="!!entry.greyed?.()"
            [class.armed]="menus.armedEntry() === entry && menus.entryConfirm.armed()"
            [appTooltip]="entry.greyed?.() ?? entry.label"
            (pointerleave)="menus.disarmEntry()"
          >
            <span class="label">{{
              menus.armedEntry() === entry && menus.entryConfirm.armed()
                ? 'Confirm ' + entry.label
                : entry.label
            }}</span>
          </button>
        </ng-template>
        @for (entry of menu.entries; track entry.label) {
          @if (entry.children) {
            <div
              class="parent"
              (pointerenter)="submenu.set(entry)"
              (pointerleave)="submenu.set(null)"
            >
              <button
                class="item"
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                data-ui="menu-item"
                [attr.aria-expanded]="submenu() === entry"
                (click)="submenu.set(entry)"
              >
                <span class="label">{{ entry.label }}</span>
                <app-icon name="chevron-right" />
              </button>
              @if (submenu() === entry) {
                <div class="menu submenu" role="menu" [class.leftward]="leftward()">
                  @for (child of entry.children; track child.label) {
                    <ng-container *ngTemplateOutlet="entryView; context: { $implicit: child }" />
                  }
                </div>
              }
            </div>
          } @else {
            <ng-container *ngTemplateOutlet="entryView; context: { $implicit: entry }" />
          }
        }
        @if (menu.entries.length && menu.actions?.length) {
          <div class="separator" role="separator"></div>
        }
        @if (menu.actions === null) {
          <div class="note">Loading…</div>
        } @else {
          @for (action of menu.actions; track action.id) {
            <button
              class="item"
              type="button"
              role="menuitem"
              data-ui="menu-item action"
              [attr.data-ui-greyed]="menus.reason(action) !== null ? '' : null"
              [class.greyed]="menus.reason(action) !== null"
              [attr.aria-disabled]="menus.reason(action) !== null"
              [appTooltip]="tip(action)"
              (click)="menus.choose(action)"
              (contextmenu)="
                $event.preventDefault();
                $event.stopPropagation();
                menus.openEntry({ x: $event.clientX, y: $event.clientY }, action)
              "
            >
              @if (side(action) === 'left') {
                <app-icon [name]="icon(action)" />
              }
              <span class="label">{{ action.label }}</span>
              @if (side(action) === 'right') {
                <app-icon [name]="icon(action)" />
              }
              @if (action.untrusted) {
                <span class="repo-tag">repo</span>
              }
              @if (action.inputs.length) {
                <span class="more" aria-hidden="true">…</span>
              }
            </button>
          } @empty {
            @if (!menu.entries.length) {
              <div class="note">No actions here</div>
            }
          }
        }
        <div class="separator" role="separator"></div>
        <button
          class="item new"
          type="button"
          role="menuitem"
          data-ui="menu-item"
          (click)="menus.chooseEntry(menu.footer)"
        >
          <app-icon name="pencil" />
          <span class="label">{{ menu.footer.label }}</span>
        </button>
      </div>
    }
  `,
  styles: `
    .menu {
      position: fixed;
      z-index: 20;
      min-width: 200px;
      max-width: 360px;
      padding: 4px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel);
      box-shadow: var(--shadow);
    }
    .parent {
      position: relative;
    }
    /* Beside its entry, or on the left when the window has no room. */
    .submenu {
      position: absolute;
      top: -5px;
      left: calc(100% + 4px);
    }
    .submenu.leftward {
      left: auto;
      right: calc(100% + 4px);
    }
    /* Bridges the gap, so the pointer keeps it open on its way over. */
    .submenu::before {
      content: '';
      position: absolute;
      inset: 0 auto 0 -9px;
      width: 9px;
    }
    .submenu.leftward::before {
      inset: 0 -9px 0 auto;
    }
    .item {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      height: 28px;
      padding: 0 10px;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--text);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .item:hover {
      background: var(--panel2);
    }
    .item.greyed {
      opacity: 0.45;
      cursor: default;
    }
    .item.armed {
      background: var(--del-text);
      color: white;
    }
    .item.greyed:hover {
      background: transparent;
    }
    .repo-tag {
      padding: 0 6px;
      border-radius: 999px;
      background: var(--warn-soft);
      color: var(--warn);
      font-size: 11px;
      font-weight: 600;
    }
    .label {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .more {
      color: var(--muted);
    }
    .item.new {
      color: var(--muted);
    }
    .item.new:hover {
      color: var(--text);
    }
    .separator {
      height: 1px;
      margin: 4px 6px;
      background: var(--line);
    }
    .note {
      padding: 6px 10px;
      color: var(--muted);
    }
  `,
})
export class ContextMenuView {
  protected readonly menus = inject(MenuStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** The entry whose submenu is open. */
  protected readonly submenu = linkedSignal<unknown, MenuEntry | null>({
    source: () => this.menus.menu(),
    computation: () => null,
  });
  /** A submenu opens on the left when the menu is near the window's right edge. */
  protected readonly leftward = signal(false);

  /** Where the menu sits, moved in so it stays inside the window. */
  protected readonly position = linkedSignal(() => this.menus.menu()?.at ?? { x: 0, y: 0 });

  constructor() {
    afterRenderEffect(() => {
      const menu = this.menus.menu();
      if (!menu) return;
      // Measured again once the actions arrive and the menu grows.
      void menu.actions;
      const box = this.host.querySelector<HTMLElement>('.menu');
      const width = box?.offsetWidth ?? 0;
      const height = box?.offsetHeight ?? 0;
      const x = Math.max(EDGE, Math.min(menu.at.x, window.innerWidth - width - EDGE));
      const y = Math.max(EDGE, Math.min(menu.at.y, window.innerHeight - height - EDGE));
      const current = this.position();
      if (current.x !== x || current.y !== y) this.position.set({ x, y });
      this.leftward.set(x + 2 * width + EDGE > window.innerWidth);
    });
  }

  protected onPointerDown(event: PointerEvent): void {
    if (!this.menus.menu()) return;
    const box = this.host.querySelector('.menu');
    if (box && event.target instanceof Node && box.contains(event.target)) return;
    this.menus.close();
  }

  protected tip(action: PlacedAction): string {
    return tooltip(action, this.menus.reason(action));
  }

  protected readonly icon = actionIcon;
  protected readonly side = menuSide;
}
