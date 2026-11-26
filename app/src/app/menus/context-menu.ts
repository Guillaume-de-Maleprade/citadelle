import { Component, ElementRef, afterRenderEffect, inject, linkedSignal } from '@angular/core';

import { PlacedAction } from '../commands/commands';
import { Icon } from '../icon/icon';
import { actionIcon, menuSide } from '../icon/action-face';
import { tooltip } from '../runs/run-store';
import { Tooltip } from '../tooltip/tooltip';
import { MenuStore } from './menu-store';

/** Space kept between the menu and the window edge. */
const EDGE = 8;

/**
 * The context menu showing (spec §20): UI-built entries, then the place's
 * actions; greyed-out ones stay visible, dimmed, with the reason in their
 * tooltip. It closes on a click outside, Esc, scrolling or leaving the window.
 */
@Component({
  selector: 'app-context-menu',
  imports: [Icon, Tooltip],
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
        @for (entry of menu.entries; track entry.label) {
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
            [title]="entry.greyed?.() ?? entry.label"
            (pointerleave)="menus.disarmEntry()"
          >
            <span class="label">{{
              menus.armedEntry() === entry && menus.entryConfirm.armed()
                ? 'Confirm ' + entry.label
                : entry.label
            }}</span>
          </button>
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
