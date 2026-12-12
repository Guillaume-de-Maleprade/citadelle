import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  Injector,
  afterEveryRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';

import { Icon } from '../icon/icon';
import { RunStore } from '../runs/run-store';
import { folderName } from '../switchers/repo-switcher';
import { TabDrag } from './tab-drag';
import { GROUP_COLORS, Tab, TabGroup, colorToken } from './tab-row';
import { TabStore } from './tab-store';
import { Tooltip } from '../tooltip/tooltip';

/** One piece of the row: a group (its chip and tabs) or a tab in no group. */
type Segment = { kind: 'group'; group: TabGroup; tabs: Tab[] } | { kind: 'tab'; tab: Tab };

/** What a menu is for: a tab or a chip. */
type MenuTarget = { kind: 'tab'; tab: Tab } | { kind: 'chip'; group: TabGroup };
/** The menu showing, at window pixels. */
type Menu = MenuTarget & { x: number; y: number };

/** How far a scroll arrow moves the row. */
const ARROW_STEP_PX = 160;

/**
 * The tab row (`docs/spec/tabs.md`): a full-width row between the title bar
 * and the toolbar. Each tab shows its repo folder name and a ✕; `+` opens an
 * empty tab; tabs and groups reorder by dragging (`TabDrag`). A group is
 * its chip and its tabs over one line of its color; the chip collapses it.
 * Tabs past the window scroll sideways, by wheel or by the edge arrows.
 */
@Component({
  selector: 'app-tab-row',
  imports: [Icon, NgTemplateOutlet, Tooltip],
  host: {
    'data-ui': 'tab-row',
    '(document:pointerdown)': 'onOutside($event)',
    '(document:pointermove)': 'drag.move($event)',
    '(document:pointerup)': 'drag.end()',
    '(window:resize)': 'measure()',
    '(document:keydown.escape)': 'closeMenu(); closeEditor()',
  },
  template: `
    <ng-template #tabView let-tab>
      <div
        class="tab"
        role="tab"
        data-ui="tab"
        [attr.data-tab]="tab.id"
        [class.missing]="tabs.missing().has(tab.id)"
        [class.dragging]="drag.is('tab', tab.id)"
        [attr.aria-selected]="tab.id === tabs.row().shown"
        [attr.data-ui-selected]="tab.id === tabs.row().shown ? '' : null"
        [attr.data-ui-running]="running(tab) ? '' : null"
        [attr.data-ui-changed]="tabs.changed().has(tab.id) ? '' : null"
        [appTooltip]="tabs.tooltipOf(tab)"
        (pointerdown)="drag.pressOn($event, { kind: 'tab', id: tab.id })"
        (click)="tabs.show(tab.id)"
        (auxclick)="$event.button === 1 ? tabs.close(tab.id) : undefined"
        (contextmenu)="openMenu($event, { kind: 'tab', tab })"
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
          appTooltip="Close tab (Ctrl+W)"
          (click)="$event.stopPropagation(); tabs.close(tab.id)"
        >
          <app-icon name="x" />
        </button>
      </div>
    </ng-template>

    <div class="strip">
      @if (overflow().left || overflow().right) {
        <button
          class="scroll"
          type="button"
          aria-label="Scroll tabs left"
          [disabled]="!overflow().left"
          (click)="scrollTabs(-1)"
        >
          <app-icon name="chevron-left" />
        </button>
      }
      <div
        #strip
        class="tabs"
        role="tablist"
        aria-label="Tabs"
        (wheel)="onWheel($event)"
        (scroll)="measure()"
      >
        @for (
          segment of segments();
          track segment.kind === 'group' ? 'g' + segment.group.id : segment.tab.id
        ) {
          @if (segment.kind === 'group') {
            @let group = segment.group;
            <div
              class="group"
              [attr.data-span]="group.id"
              [class.dragging]="drag.is('group', group.id)"
              [style.--group]="color(group.color)"
            >
              <button
                class="chip"
                type="button"
                data-ui="tab-group"
                [attr.data-group]="group.id"
                [attr.data-ui-collapsed]="group.collapsed ? '' : null"
                [appTooltip]="(group.collapsed ? 'Expand ' : 'Collapse ') + groupLabel(group)"
                [attr.aria-expanded]="!group.collapsed"
                (pointerdown)="drag.pressOn($event, { kind: 'group', id: group.id })"
                (click)="drag.swallowClick() || tabs.setCollapsed(group.id, !group.collapsed)"
                (contextmenu)="openMenu($event, { kind: 'chip', group })"
              >
                @if (group.name) {
                  <span class="chip-name">{{ group.name }}</span>
                } @else {
                  <span class="dot" aria-hidden="true"></span>
                }
                @if (group.collapsed && groupRunning(group)) {
                  <span class="spinner" aria-label="A run is going"></span>
                }
              </button>
              @for (tab of segment.tabs; track tab.id) {
                <ng-container *ngTemplateOutlet="tabView; context: { $implicit: tab }" />
              }
            </div>
          } @else {
            <ng-container *ngTemplateOutlet="tabView; context: { $implicit: segment.tab }" />
          }
        }
      </div>
      @if (overflow().left || overflow().right) {
        <button
          class="scroll"
          type="button"
          aria-label="Scroll tabs right"
          [disabled]="!overflow().right"
          (click)="scrollTabs(1)"
        >
          <app-icon name="chevron-right" />
        </button>
      }
      <button
        class="new"
        type="button"
        aria-label="New tab"
        appTooltip="New tab (Ctrl+T)"
        (click)="tabs.newTab()"
      >
        <app-icon name="plus" />
      </button>
    </div>

    @if (menu(); as menu) {
      <div class="menu" role="menu" [style.left.px]="menu.x" [style.top.px]="menu.y">
        @if (menu.kind === 'tab') {
          @if (menu.tab.path !== null) {
            <button type="button" role="menuitem" (click)="newGroup(menu.tab)">
              Add to new group
            </button>
            @for (group of otherGroups(menu.tab); track group.id) {
              <button
                type="button"
                role="menuitem"
                (click)="act(tabs.addToGroup(menu.tab.id, group.id))"
              >
                <span class="swatch" [style.background]="color(group.color)"></span>
                Add to group{{ group.name ? ' ▸ ' + group.name : '' }}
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
          <button type="button" role="menuitem" (click)="openEditor(menu.group.id)">
            Edit name and color…
          </button>
          <button type="button" role="menuitem" (click)="act(tabs.ungroup(menu.group.id))">
            Ungroup
          </button>
          <button type="button" role="menuitem" (click)="act(tabs.closeGroup(menu.group.id))">
            Close group
          </button>
        }
      </div>
    }

    @if (editingGroup(); as group) {
      <div
        class="editor"
        role="dialog"
        aria-label="Edit group"
        [style.--group]="color(group.color)"
        [style.left.px]="editorAt().x"
        [style.top.px]="editorAt().y"
      >
        <input
          class="group-name"
          type="text"
          placeholder="Name this group"
          aria-label="Group name"
          spellcheck="false"
          [value]="group.name"
          (input)="tabs.rename(group.id, $any($event.target).value)"
          (keydown.enter)="closeEditor()"
        />
        <div class="colors" role="radiogroup" aria-label="Color">
          @for (choice of colors; track choice) {
            <button
              class="swatch-button"
              type="button"
              role="radio"
              [attr.aria-checked]="choice === group.color"
              [attr.aria-label]="choice"
              [appTooltip]="choice"
              [style.background]="color(choice)"
              (click)="tabs.recolor(group.id, choice)"
            ></button>
          }
        </div>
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
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly colors = GROUP_COLORS;
  protected readonly color = colorToken;
  protected readonly menu = signal<Menu | null>(null);
  /** The group whose editor is open, and where it opened. */
  private readonly editing = signal<number | null>(null);
  protected readonly editorAt = signal({ x: 0, y: 0 });
  protected readonly editingGroup = computed(
    () => this.tabs.row().groups.find((group) => group.id === this.editing()) ?? null,
  );
  private readonly strip = viewChild<ElementRef<HTMLElement>>('strip');
  protected readonly drag = new TabDrag(
    this.tabs,
    () => this.strip()?.nativeElement,
    inject(Injector),
  );
  /** Whether tabs are hidden past each end of the row. */
  protected readonly overflow = signal(
    { left: false, right: false },
    { equal: (a, b) => a.left === b.left && a.right === b.right },
  );

  constructor() {
    afterEveryRender(() => this.measure());
  }

  /** The row in order: each group as its chip and tabs (none while collapsed), and lone tabs. */
  protected readonly segments = computed((): Segment[] => {
    const row = this.tabs.row();
    const segments: Segment[] = [];
    for (const tab of row.tabs) {
      const group = row.groups.find((group) => group.id === tab.group);
      const last = segments.at(-1);
      if (!group) segments.push({ kind: 'tab', tab });
      else if (last?.kind === 'group' && last.group.id === group.id) {
        if (!group.collapsed) last.tabs.push(tab);
      } else segments.push({ kind: 'group', group, tabs: group.collapsed ? [] : [tab] });
    }
    return segments;
  });

  protected label(tab: Tab): string {
    const root = this.tabs.rootOf(tab);
    return root === null ? 'New tab' : folderName(root);
  }

  protected groupLabel(group: TabGroup): string {
    return group.name || 'group';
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
    this.closeEditor();
    this.menu.set({ ...target, x: event.clientX, y: event.clientY });
  }

  closeMenu(): void {
    this.menu.set(null);
  }

  protected act(done: Promise<unknown>): void {
    this.closeMenu();
    void done;
  }

  /** Add to new group: the new group's editor opens on its name. */
  protected async newGroup(tab: Tab): Promise<void> {
    this.closeMenu();
    const group = await this.tabs.addToNewGroup(tab.id);
    if (group !== null) this.openEditor(group);
  }

  /** Opens the group's name and color editor under its chip. */
  protected openEditor(group: number): void {
    this.closeMenu();
    if (this.tabs.row().groups.find((g) => g.id === group)?.collapsed)
      void this.tabs.setCollapsed(group, false);
    this.editing.set(group);
    requestAnimationFrame(() => {
      const chip = this.host.querySelector(`[data-group="${group}"]`)?.getBoundingClientRect();
      // Under the chip, kept inside the window.
      const width = this.host.querySelector('.editor')?.getBoundingClientRect().width ?? 0;
      if (chip)
        this.editorAt.set({
          x: Math.max(8, Math.min(chip.left, window.innerWidth - width - 8)),
          y: chip.bottom + 6,
        });
      this.host.querySelector<HTMLInputElement>('.group-name')?.focus();
    });
  }

  /** Closes the editor; the name is saved trimmed. */
  closeEditor(): void {
    const group = this.editingGroup();
    this.editing.set(null);
    if (group && group.name !== group.name.trim())
      void this.tabs.rename(group.id, group.name.trim());
  }

  protected onOutside(event: PointerEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    if (!target?.closest('.menu')) this.closeMenu();
    if (!target?.closest('.editor')) this.closeEditor();
  }

  measure(): void {
    const strip = this.strip()?.nativeElement;
    if (!strip) return;
    this.overflow.set({
      left: strip.scrollLeft > 0,
      right: strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1,
    });
  }

  /** A plain wheel scrolls the row sideways while tabs overflow it. */
  protected onWheel(event: WheelEvent): void {
    const strip = event.currentTarget as HTMLElement;
    if (strip.scrollWidth <= strip.clientWidth) return;
    if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    event.preventDefault();
    strip.scrollLeft +=
      event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 16 : event.deltaY;
  }

  protected scrollTabs(direction: 1 | -1): void {
    this.strip()?.nativeElement.scrollBy({ left: direction * ARROW_STEP_PX, behavior: 'smooth' });
  }
}
