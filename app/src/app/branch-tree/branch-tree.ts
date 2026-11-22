import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, ElementRef, afterRenderEffect, inject } from '@angular/core';

import { Divider } from '../divider/divider';
import { Icon } from '../icon/icon';
import { IconName } from '../icon/built-in-icons';
import { PaneFocus } from '../keyboard/pane-focus';
import { ViewSync } from '../refresh/view-sync';
import { BranchTreeStore, TreeNode } from './branch-tree-store';

@Component({
  selector: 'app-branch-tree',
  imports: [Icon, Divider, NgTemplateOutlet],
  host: {
    'data-ui': 'branch-tree',
    '[class.pinned]': 'tree.pinned()',
    '[class.operation]': '!!tree.branches.operation()',
    '[style.width.px]': 'tree.pinned() ? tree.width() : 44',
    '(pointerenter)': 'tree.enterPointer()',
    '(pointerleave)': 'tree.leavePointer()',
  },
  template: `
    <ng-template #toggle>
      <button
        type="button"
        class="toggle"
        [title]="(tree.pinned() ? 'Unpin branch tree' : 'Pin branch tree') + ' (Ctrl+B)'"
        [attr.aria-label]="tree.pinned() ? 'Unpin branch tree' : 'Pin branch tree'"
        (click)="togglePinned()"
      >
        <app-icon [name]="tree.pinned() ? 'lucide:panel-left-close' : 'lucide:panel-left-open'" />
      </button>
    </ng-template>
    @if (!tree.pinned()) {
      <div class="rail" data-ui="branch-rail">
        <ng-container *ngTemplateOutlet="toggle" />
        @for (section of tree.tree(); track section.id) {
          <button
            type="button"
            [title]="section.label + ' (' + section.count + ')'"
            [attr.aria-label]="'Pin branch tree: ' + section.label"
            (click)="pinSection(section)"
          >
            <app-icon [name]="sectionIcon(section.id)" /><small>{{ section.count }}</small>
          </button>
        }
        <div
          class="branch-label"
          [title]="tree.branches.lockReason() ?? tree.branches.label() ?? 'Branch tree'"
        >
          <app-icon [name]="tree.branches.operation()?.kind === 'rebase' ? 'rebase' : 'branch'" />
          <span>{{ tree.branches.label() }}</span>
        </div>
      </div>
    }
    @if (tree.visible()) {
      <section
        class="tree card"
        data-ui="branch-panel"
        [class.overlay]="!tree.pinned()"
        [style.width.px]="tree.width()"
      >
        <header>
          <ng-container *ngTemplateOutlet="toggle" />
          <h2>Branches</h2>
        </header>
        @if (tree.branches.lockReason(); as reason) {
          <p class="lock">{{ reason }}</p>
        }
        <input
          class="filter"
          aria-label="Filter branches, tags and stashes"
          placeholder="Filter…"
          [value]="tree.query()"
          (input)="tree.setQuery($any($event.target).value)"
          (keydown)="filterKey($event)"
        />
        <div
          class="rows"
          role="tree"
          tabindex="0"
          aria-label="Branch tree"
          data-pane="branches"
          [attr.aria-activedescendant]="activeDomId()"
          (keydown)="onKey($event)"
        >
          @for (row of tree.rows(); track row.node.id; let i = $index) {
            <div
              role="treeitem"
              [id]="'branch-tree-row-' + i"
              [attr.data-node]="row.node.id"
              class="row"
              data-ui="branch-row"
              [attr.data-ui-selected]="row.node.id === tree.selected() ? '' : null"
              [attr.data-ui-current]="row.node.ref?.current ? '' : null"
              [class.focused]="row.node.id === tree.active()"
              [class.selected]="row.node.id === tree.selected()"
              [class.current]="row.node.ref?.current"
              [class.section]="row.node.kind === 'section'"
              [attr.aria-level]="row.depth + 1"
              [attr.aria-expanded]="
                row.node.kind === 'section' || row.node.kind === 'folder'
                  ? tree.expanded().has(row.node.id) || !!tree.query()
                  : null
              "
              [attr.aria-selected]="row.node.id === tree.selected()"
              [style.padding-left.px]="8 + row.depth * 14"
              [title]="row.node.ref?.name ?? row.node.label"
              (click)="select(row.node)"
              (dblclick)="tree.checkout(row.node)"
              (contextmenu)="menu($event, row.node)"
            >
              @if (row.node.kind === 'section' || row.node.kind === 'folder') {
                <app-icon
                  name="chevron"
                  [class.collapsed]="!tree.expanded().has(row.node.id) && !tree.query()"
                />
              } @else {
                <app-icon
                  [name]="
                    row.node.stash ? 'stash' : row.node.ref?.kind === 'tag' ? 'tag' : 'branch'
                  "
                />
              }
              @if (row.node.ref?.current) {
                <span class="dot">●</span>
              }
              <span class="label">{{ row.node.label }}</span>
              @if (row.node.kind === 'section' || row.node.kind === 'folder') {
                <small>{{ row.node.count }}</small>
              }
              @if (row.node.ref?.ahead) {
                <small [title]="row.node.ref?.ahead + ' ahead of upstream'"
                  >↑{{ row.node.ref?.ahead }}</small
                >
              }
              @if (row.node.ref?.behind) {
                <small [title]="row.node.ref?.behind + ' behind upstream'"
                  >↓{{ row.node.ref?.behind }}</small
                >
              }
            </div>
          } @empty {
            <p class="empty">No matching refs</p>
          }
        </div>
      </section>
    }
    @if (tree.pinned()) {
      <app-divider
        class="tree-divider"
        (pointerdown)="beginResize($event)"
        (pointercancel)="endResize()"
        (lostpointercapture)="endResize()"
        (move)="resize($event)"
        (release)="resize($event, true)"
        (reset)="tree.resize(260, true)"
      />
    }
  `,
  styles: `
    :host {
      position: relative;
      display: flex;
      flex: none;
      min-width: 0;
    }
    .rail {
      width: 44px;
      border-radius: 9px;
      background: var(--panel);
      box-shadow: var(--shadow-card);
      overflow: hidden;
    }
    button {
      border: 0;
      background: transparent;
      color: var(--muted);
      font: inherit;
      cursor: pointer;
    }
    button:hover {
      background: var(--panel2);
      color: var(--accent);
    }
    .rail > button,
    .rail > .branch-label {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      width: 44px;
      padding: 9px 0;
    }
    .rail > .branch-label {
      writing-mode: vertical-rl;
      flex-direction: row;
      gap: 10px;
      padding: 14px 11px;
      color: var(--muted);
      overflow: hidden;
      max-height: 50%;
    }
    .branch-label span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    :host.operation .rail {
      background: var(--warn-soft);
    }
    :host.operation .rail button,
    :host.operation .rail .branch-label {
      color: var(--warn);
    }
    .tree {
      display: flex;
      flex-direction: column;
      min-height: 0;
      height: 100%;
      box-sizing: border-box;
    }
    .tree.overlay {
      position: absolute;
      left: 0;
      top: 0;
      z-index: 10;
      /* Over the rail, so the header toggle covers the rail's own; an inset
         outline keeps both toggles in exactly the same spot. */
      outline: 1px solid var(--line);
      outline-offset: -1px;
    }
    header {
      display: flex;
      align-items: center;
      padding-right: 12px;
      border-bottom: 1px solid var(--line);
    }
    h2 {
      margin: 0;
      font-size: 16px;
    }
    /* Same box as the rail's toggle (.rail > button): 44 px wide, 9 px above the icon. */
    header .toggle {
      display: flex;
      flex: none;
      justify-content: center;
      width: 44px;
      padding: 9px 0;
      border-radius: var(--radius-lg) 0 0 0;
    }
    .filter {
      width: calc(100% - 2 * var(--gap));
      box-sizing: border-box;
      margin: var(--gap);
      padding: 6px 8px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--panel2);
      color: var(--text);
      font: inherit;
    }
    .rows {
      overflow: auto;
      outline: none;
      flex: 1;
      min-height: 0;
      padding-bottom: 8px;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 5px;
      min-height: 28px;
      padding-right: 9px;
      cursor: default;
      user-select: none;
    }
    .row:hover {
      background: var(--panel2);
    }
    .row.selected {
      background: var(--accent-soft);
    }
    .rows:focus .row.focused {
      box-shadow: inset 2px 0 var(--accent);
      background: var(--panel2);
    }
    .row.current {
      font-weight: 700;
    }
    .row.section {
      color: var(--muted);
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .row app-icon {
      flex: none;
      width: 16px;
      height: 16px;
    }
    .row app-icon.collapsed {
      transform: rotate(-90deg);
    }
    .label {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    small {
      font: 10px var(--mono);
      color: var(--muted);
    }
    .dot {
      font-size: 8px;
      color: var(--accent);
    }
    .lock {
      margin: 0;
      padding: 6px 10px;
      color: var(--warn);
      background: var(--warn-soft);
      font-size: 11px;
    }
    .empty {
      padding: 8px;
      color: var(--muted);
    }
    .tree-divider {
      position: absolute;
      top: 0;
      bottom: 0;
      right: -3px;
    }
  `,
})
export class BranchTree {
  protected readonly tree = inject(BranchTreeStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly sync = inject(ViewSync);
  private dragRelease: (() => void) | null = null;

  constructor() {
    const dispose = inject(PaneFocus).register('branches', () => {
      this.tree.show();
      requestAnimationFrame(() => this.focus());
    });
    inject(DestroyRef).onDestroy(() => {
      dispose();
      this.dragRelease?.();
    });
    afterRenderEffect(() => {
      this.tree.active();
      this.host.querySelector<HTMLElement>('.row.focused')?.scrollIntoView?.({ block: 'nearest' });
    });
  }
  protected activeDomId(): string | null {
    const index = this.tree.rows().findIndex((row) => row.node.id === this.tree.active());
    return index < 0 ? null : `branch-tree-row-${index}`;
  }
  protected sectionIcon(id: string): IconName {
    const icons: Record<string, IconName> = {
      pinned: 'check',
      local: 'branch',
      remotes: 'repo',
      tags: 'tag',
      stashes: 'stash',
    };
    return icons[id] ?? 'branch';
  }
  /** Pinning removes the rail and its button: keep focus on the same spot,
   * the header's toggle. Unpinning's focus rule lives in the store. */
  protected togglePinned(): void {
    const fromRail =
      !this.tree.pinned() && !!this.host.querySelector('.rail')?.contains(document.activeElement);
    this.tree.togglePinned();
    if (fromRail)
      requestAnimationFrame(() => this.host.querySelector<HTMLElement>('header .toggle')?.focus());
  }
  protected pinSection(node: TreeNode): void {
    this.pinTree();
    if (!this.tree.expanded().has(node.id)) this.tree.toggle(node);
    this.tree.active.set(node.id);
  }
  private pinTree(): void {
    this.tree.setPinned(true);
    requestAnimationFrame(() => this.focus());
  }
  private focus(): void {
    this.host.querySelector<HTMLElement>('.rows')?.focus();
  }
  protected select(node: TreeNode): void {
    this.focus();
    void this.tree.select(node);
  }
  protected menu(event: MouseEvent, node: TreeNode): void {
    event.preventDefault();
    event.stopPropagation();
    void this.tree.menu(node, { x: event.clientX, y: event.clientY });
  }
  protected onKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing || this.tree.hasMenu())
      return;
    if (this.tree.key(event.key)) event.preventDefault();
  }
  protected filterKey(event: KeyboardEvent): void {
    if (['ArrowDown', 'ArrowUp', 'Escape', 'Enter'].includes(event.key)) this.onKey(event);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') this.focus();
  }
  protected resize(share: number, save = false): void {
    this.dragRelease ??= this.sync.hold();
    this.tree.resize(share * this.host.getBoundingClientRect().width, save);
    if (save) {
      this.dragRelease();
      this.dragRelease = null;
    }
  }
  protected beginResize(event: PointerEvent): void {
    if (event.button === 0) this.dragRelease ??= this.sync.hold();
  }
  protected endResize(): void {
    if (!this.dragRelease) return;
    this.tree.resize(this.tree.width(), true);
    this.dragRelease();
    this.dragRelease = null;
  }
}
