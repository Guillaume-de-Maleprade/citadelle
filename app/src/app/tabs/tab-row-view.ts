import { Component, computed, inject, signal } from '@angular/core';

import { Icon } from '../icon/icon';
import { RunStore } from '../runs/run-store';
import { folderName } from '../switchers/repo-switcher';
import { GROUP_COLORS, GroupColor, Tab, TabGroup, colorToken } from './tab-row';
import { TabStore } from './tab-store';

/** One item of the row: a group's chip, or a tab. */
type Item = { kind: 'chip'; group: TabGroup } | { kind: 'tab'; tab: Tab };

/** What a menu is for: a tab or a chip. */
type MenuTarget = { kind: 'tab'; tab: Tab } | { kind: 'chip'; group: TabGroup };
/** The menu showing, at window pixels. */
type Menu = MenuTarget & { x: number; y: number };

/**
 * The tab row (`docs/spec/tabs.md`): a full-width row between the title bar
 * and the toolbar. Each tab shows its repo folder name and a ✕; `+` opens an
 * empty tab; tabs reorder by dragging. A group's chip collapses it.
 */
@Component({
  selector: 'app-tab-row',
  imports: [Icon],
  host: {
    'data-ui': 'tab-row',
    '(document:pointerdown)': 'onOutside($event)',
    '(document:keydown.escape)': 'closeMenu()',
  },
  template: `
    <div class="tabs" role="tablist" aria-label="Tabs">
      @for (item of items(); track item.kind === 'chip' ? 'g' + item.group.id : item.tab.id) {
        @if (item.kind === 'chip') {
          @let group = item.group;
          <button
            class="chip"
            type="button"
            data-ui="tab-group"
            [attr.data-ui-collapsed]="group.collapsed ? '' : null"
            [style.--group]="color(group.color)"
            [title]="(group.collapsed ? 'Expand ' : 'Collapse ') + groupLabel(group)"
            [attr.aria-expanded]="!group.collapsed"
            (click)="tabs.setCollapsed(group.id, !group.collapsed)"
            (contextmenu)="openMenu($event, { kind: 'chip', group })"
            (dragover)="onDragOver($event, null)"
            (drop)="onDrop($event, firstIndex(group))"
          >
            @if (renaming() === group.id) {
              <input
                class="rename"
                aria-label="Group name"
                [value]="group.name"
                (click)="$event.stopPropagation()"
                (keydown.enter)="finishRename(group, $any($event.target).value)"
                (keydown.escape)="$event.stopPropagation(); renaming.set(null)"
                (blur)="finishRename(group, $any($event.target).value)"
              />
            } @else if (group.name) {
              <span class="chip-name">{{ group.name }}</span>
            } @else {
              <span class="dot" aria-hidden="true"></span>
            }
            @if (group.collapsed && groupRunning(group)) {
              <span class="spinner" aria-label="A run is going"></span>
            }
          </button>
        } @else {
          @let tab = item.tab;
          <div
            class="tab"
            role="tab"
            data-ui="tab"
            draggable="true"
            [class.missing]="tabs.missing().has(tab.id)"
            [class.grouped]="tab.group !== null"
            [style.--group]="tabColor(tab)"
            [attr.aria-selected]="tab.id === tabs.row().shown"
            [attr.data-ui-selected]="tab.id === tabs.row().shown ? '' : null"
            [attr.data-ui-running]="running(tab) ? '' : null"
            [attr.data-ui-changed]="tabs.changed().has(tab.id) ? '' : null"
            [title]="tabs.rootOf(tab) ?? 'New tab'"
            (click)="tabs.show(tab.id)"
            (auxclick)="$event.button === 1 && tabs.close(tab.id)"
            (contextmenu)="openMenu($event, { kind: 'tab', tab })"
            (dragstart)="dragging.set(tab.id)"
            (dragend)="dragging.set(null)"
            (dragover)="onDragOver($event, tab)"
            (drop)="onDrop($event, dropIndex(tab, $event))"
          >
            @if (running(tab)) {
              <span class="spinner" aria-label="A run is going"></span>
            }
            <span class="name">{{ label(tab) }}</span>
            @if (tabs.changed().has(tab.id)) {
              <span class="changed" aria-label="Changed"></span>
            }
            <button
              class="close"
              type="button"
              aria-label="Close tab"
              title="Close tab (Ctrl+W)"
              (click)="$event.stopPropagation(); tabs.close(tab.id)"
            >
              <app-icon name="x" />
            </button>
          </div>
        }
      }
      <button
        class="new"
        type="button"
        aria-label="New tab"
        title="New tab (Ctrl+T)"
        (click)="tabs.newTab()"
        (dragover)="onDragOver($event, null)"
        (drop)="onDrop($event, tabs.row().tabs.length - 1)"
      >
        <app-icon name="plus" />
      </button>
    </div>
    @if (menu(); as menu) {
      <div class="menu" role="menu" [style.left.px]="menu.x" [style.top.px]="menu.y">
        @if (menu.kind === 'tab') {
          @if (menu.tab.path !== null) {
            <button type="button" role="menuitem" (click)="act(tabs.addToNewGroup(menu.tab.id))">
              Add to new group
            </button>
            @for (group of otherGroups(menu.tab); track group.id) {
              <button
                type="button"
                role="menuitem"
                (click)="act(tabs.addToGroup(menu.tab.id, group.id))"
              >
                <span class="swatch" [style.background]="color(group.color)"></span>
                Add to group ▸ {{ groupLabel(group) }}
              </button>
            }
            @if (menu.tab.group !== null) {
              <button
                type="button"
                role="menuitem"
                (click)="act(tabs.removeFromGroup(menu.tab.id))"
              >
                Remove from group
              </button>
            }
            <div class="separator" role="separator"></div>
          }
          <button type="button" role="menuitem" (click)="act(tabs.close(menu.tab.id))">
            Close tab
          </button>
        } @else {
          <button type="button" role="menuitem" (click)="startRename(menu.group)">Rename</button>
          <div class="colors" role="group" aria-label="Color">
            @for (choice of colors; track choice) {
              <button
                class="swatch-button"
                type="button"
                role="menuitemradio"
                [attr.aria-checked]="choice === menu.group.color"
                [attr.aria-label]="choice"
                [title]="choice"
                [style.background]="color(choice)"
                (click)="act(tabs.recolor(menu.group.id, choice))"
              ></button>
            }
          </div>
          <button type="button" role="menuitem" (click)="act(tabs.ungroup(menu.group.id))">
            Ungroup
          </button>
          <button type="button" role="menuitem" (click)="act(tabs.closeGroup(menu.group.id))">
            Close group
          </button>
        }
      </div>
    }
    @if (tabs.pendingClose(); as pending) {
      <div class="backdrop"></div>
      <section class="confirm" role="alertdialog" aria-label="Close tab">
        <p>{{ pending.label }} is running. Close and stop it?</p>
        <div class="buttons">
          <button type="button" (click)="tabs.cancelClose()">Cancel</button>
          <button class="primary" type="button" (click)="tabs.confirmClose()">
            Close and stop
          </button>
        </div>
      </section>
    }
  `,
  styleUrl: './tab-row-view.css',
})
export class TabRowView {
  protected readonly tabs = inject(TabStore);
  private readonly runs = inject(RunStore);
  protected readonly colors = GROUP_COLORS;
  protected readonly color = colorToken;
  protected readonly menu = signal<Menu | null>(null);
  protected readonly renaming = signal<number | null>(null);
  protected readonly dragging = signal<number | null>(null);

  /** The row's items: each group's chip before its tabs, a collapsed group's tabs left out. */
  protected readonly items = computed((): Item[] => {
    const row = this.tabs.row();
    const items: Item[] = [];
    let open: number | null = null;
    for (const tab of row.tabs) {
      const group = row.groups.find((group) => group.id === tab.group);
      if (group && tab.group !== open) items.push({ kind: 'chip', group });
      open = tab.group;
      if (!group?.collapsed) items.push({ kind: 'tab', tab });
    }
    return items;
  });

  protected label(tab: Tab): string {
    const root = this.tabs.rootOf(tab);
    return root === null ? 'New tab' : folderName(root);
  }

  protected groupLabel(group: TabGroup): string {
    return group.name || 'unnamed group';
  }

  protected tabColor(tab: Tab): string | null {
    const group = this.tabs.row().groups.find((group) => group.id === tab.group);
    return group ? colorToken(group.color) : null;
  }

  protected running(tab: Tab): boolean {
    const root = this.tabs.rootOf(tab);
    return root !== null && this.runs.running().has(root);
  }

  protected groupRunning(group: TabGroup): boolean {
    return this.tabs.row().tabs.some((tab) => tab.group === group.id && this.running(tab));
  }

  protected otherGroups(tab: Tab): readonly TabGroup[] {
    return this.tabs.row().groups.filter((group) => group.id !== tab.group);
  }

  protected openMenu(event: MouseEvent, target: MenuTarget): void {
    event.preventDefault();
    this.menu.set({ ...target, x: event.clientX, y: event.clientY });
  }

  closeMenu(): void {
    this.menu.set(null);
  }

  protected act(done: Promise<void>): void {
    this.closeMenu();
    void done;
  }

  protected onOutside(event: PointerEvent): void {
    if (event.target instanceof Element && event.target.closest('.menu')) return;
    this.closeMenu();
  }

  protected startRename(group: TabGroup): void {
    this.closeMenu();
    this.renaming.set(group.id);
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>('app-tab-row .rename')?.select(),
    );
  }

  protected finishRename(group: TabGroup, name: string): void {
    if (this.renaming() !== group.id) return;
    this.renaming.set(null);
    void this.tabs.rename(group.id, name);
  }

  /** Where a dragged tab lands before its group: the index of its first tab, without the dragged one. */
  protected firstIndex(group: TabGroup): number {
    return this.withoutDragged().findIndex((tab) => tab.group === group.id);
  }

  /** Dropped on `target`: before it on its left half, after it on its right half. */
  protected dropIndex(target: Tab, event: DragEvent): number {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const at = this.withoutDragged().findIndex((tab) => tab.id === target.id);
    return event.clientX > box.left + box.width / 2 ? at + 1 : at;
  }

  protected onDragOver(event: DragEvent, target: Tab | null): void {
    if (this.dragging() === null || target?.id === this.dragging()) return;
    event.preventDefault();
  }

  protected onDrop(event: DragEvent, index: number): void {
    const id = this.dragging();
    this.dragging.set(null);
    if (id === null || index < 0) return;
    event.preventDefault();
    void this.tabs.move(id, index);
  }

  private withoutDragged(): Tab[] {
    return this.tabs.row().tabs.filter((tab) => tab.id !== this.dragging());
  }
}
