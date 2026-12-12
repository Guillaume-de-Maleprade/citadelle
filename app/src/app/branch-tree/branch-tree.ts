import { Component, DestroyRef, ElementRef, afterRenderEffect, inject } from '@angular/core';

import { Divider } from '../divider/divider';
import { Icon } from '../icon/icon';
import { PaneFocus } from '../keyboard/pane-focus';
import { ViewSync } from '../refresh/view-sync';
import { BranchTreeStore, TreeNode } from './branch-tree-store';
import { Tooltip } from '../tooltip/tooltip';
import { hasFolders } from './tree-folders';
import { EyeState, FolderEyeState, LOCK_TOOLTIP } from './branch-visibility';

/** A leaf row has no icon: its name sits where a group row's name does,
 * after the 16 px chevron and the 5 px gap. */
const LEAF_OFFSET = 16 + 5;

@Component({
  selector: 'app-branch-tree',
  imports: [Icon, Divider, Tooltip],
  host: {
    'data-ui': 'branch-tree',
    '[class.hidden]': '!tree.shown()',
    '[style.width.px]': 'tree.width()',
  },
  template: `
    @if (tree.shown()) {
      <section class="tree card" data-ui="branch-panel">
        @if (tree.branchCheckout.lockReason(); as reason) {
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
              [class.missing]="row.node.worktree?.missing"
              [attr.aria-level]="row.depth + 1"
              [attr.aria-expanded]="
                isGroup(row.node) ? tree.expanded().has(row.node.id) || !!tree.query() : null
              "
              [attr.aria-selected]="row.node.id === tree.selected()"
              [style.padding-left.px]="8 + row.depth * 12 + (isGroup(row.node) ? 0 : LEAF_OFFSET)"
              [appTooltip]="row.node.worktree?.path ?? row.node.ref?.name ?? row.node.label"
              (click)="select(row.node)"
              (dblclick)="tree.checkout(row.node)"
              (contextmenu)="menu($event, row.node)"
            >
              @if (isGroup(row.node)) {
                <app-icon
                  name="chevron-down"
                  [class.collapsed]="!tree.expanded().has(row.node.id) && !tree.query()"
                />
              }
              <span class="label">{{ row.node.label }}</span>
              @if (row.node.kind === 'section' && hasFolders(row.node)) {
                @let open = tree.allFoldersOpen(row.node);
                <button
                  type="button"
                  class="add expand-all"
                  [attr.aria-label]="open ? 'Collapse all folders' : 'Expand all folders'"
                  [appTooltip]="open ? 'Collapse all folders' : 'Expand all folders'"
                  (click)="$event.stopPropagation(); tree.toggleAllFolders(row.node)"
                  (dblclick)="$event.stopPropagation()"
                >
                  <app-icon [name]="open ? 'chevrons-down-up' : 'chevrons-up-down'" />
                </button>
              }
              @if (isGroup(row.node)) {
                <small>{{ row.node.count }}</small>
              }
              @if (row.node.id === 'local' && tree.newBranch.action()) {
                @let reason = tree.newBranch.reason();
                <button
                  type="button"
                  class="add"
                  aria-label="New branch"
                  [class.greyed]="reason"
                  [attr.aria-disabled]="reason ? 'true' : null"
                  [appTooltip]="reason ?? 'New branch'"
                  (click)="$event.stopPropagation(); reason || tree.newBranch.start()"
                  (dblclick)="$event.stopPropagation()"
                >
                  <app-icon name="plus" />
                </button>
              }
              @if (row.node.id === 'worktrees') {
                <button
                  type="button"
                  class="add"
                  aria-label="Create worktree…"
                  appTooltip="Create worktree…"
                  (click)="$event.stopPropagation(); tree.worktrees.openCreate()"
                  (dblclick)="$event.stopPropagation()"
                >
                  <app-icon name="plus" />
                </button>
              }
              @if (row.node.worktree; as worktree) {
                @if (worktree.branch) {
                  <small>{{ worktree.branch }}</small>
                }
                @if (worktree.main) {
                  <app-icon class="mark" name="house" appTooltip="Main worktree" />
                }
                @if (worktree.locked) {
                  <app-icon class="mark" name="lock" appTooltip="Locked" />
                }
                @if (worktree.missing) {
                  <small appTooltip="Its folder is gone: Prune clears it">missing</small>
                }
              }
              @if (row.node.ref && tree.worktreeOf(row.node.ref); as elsewhere) {
                <app-icon
                  class="mark"
                  name="folder-git-2"
                  [appTooltip]="'Checked out in ' + elsewhere.path"
                />
              }
              @if (tree.eye(row.node); as eye) {
                @let label = eyeLabel(eye);
                <button
                  type="button"
                  class="add eye"
                  [class.off]="eye.state === 'off'"
                  [class.mixed]="eye.state === 'mixed'"
                  [class.locked]="eye.state === 'locked'"
                  [attr.aria-disabled]="eye.state === 'locked' ? 'true' : null"
                  [attr.aria-label]="label"
                  [appTooltip]="label"
                  (click)="$event.stopPropagation(); tree.toggleVisibility(row.node)"
                  (dblclick)="$event.stopPropagation()"
                >
                  <app-icon [name]="eyeIcon[eye.state]" />
                </button>
              }
              @if (row.node.ref?.ahead) {
                <small [appTooltip]="row.node.ref?.ahead + ' ahead of upstream'"
                  >↑{{ row.node.ref?.ahead }}</small
                >
              }
              @if (row.node.ref?.behind) {
                <small [appTooltip]="row.node.ref?.behind + ' behind upstream'"
                  >↓{{ row.node.ref?.behind }}</small
                >
              }
            </div>
          } @empty {
            <p class="empty">No matching refs</p>
          }
        </div>
      </section>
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
    :host.hidden {
      display: none;
    }
    .tree {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      height: 100%;
      box-sizing: border-box;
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
      height: 22px;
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
    /* The current branch: tinted with an accent stripe; snippets can restyle it
       through --accent-soft and --accent. */
    .row.current {
      background: var(--accent-soft);
      box-shadow: inset 3px 0 var(--accent);
      font-weight: 700;
    }
    /* Keep the current branch's look under the keyboard cursor; outline it instead. */
    .rows:focus .row.focused.current {
      background: var(--accent-soft);
      box-shadow: inset 3px 0 var(--accent);
      outline: 1px solid var(--accent);
      outline-offset: -1px;
    }
    .row.missing {
      opacity: 0.5;
    }
    .row app-icon.mark {
      width: 12px;
      height: 12px;
      color: var(--muted);
    }
    .add {
      display: inline-flex;
      padding: 0;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
    /* The section row's expand/collapse-all button and a shown row's eye
       show on hover only; a hidden or mixed row's eye always shows. */
    .expand-all,
    .eye {
      visibility: hidden;
    }
    .row:hover .expand-all,
    .expand-all:focus-visible,
    .row:hover .eye,
    .eye:focus-visible,
    .eye.off,
    .eye.mixed {
      visibility: visible;
    }
    .eye.locked {
      cursor: default;
      opacity: 0.5;
    }
    .eye.locked:hover {
      background: transparent;
      color: var(--muted);
    }
    .add:hover {
      background: var(--panel);
      color: var(--text);
    }
    .add.greyed {
      cursor: default;
      opacity: 0.5;
    }
    .add.greyed:hover {
      background: transparent;
      color: var(--muted);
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
      font: 400 10px var(--mono);
      color: var(--muted);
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
    /* Fills the gap between the tree and the history card exactly, so its
       centre is where Divider puts the pointer. */
    .tree-divider {
      position: absolute;
      top: 0;
      bottom: 0;
      right: calc(var(--gap) * -1);
      margin: 0;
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
      this.tree.setShown(true);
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
  protected readonly isGroup = (node: TreeNode): boolean =>
    node.kind === 'section' || node.kind === 'folder';
  protected readonly hasFolders = hasFolders;
  protected readonly eyeIcon = {
    on: 'eye',
    locked: 'eye',
    off: 'eye-off',
    mixed: 'eye-dashed',
  } as const;

  /** The eye's label and tooltip: what a click does, or why it can't. A
   * mixed folder shows them all. */
  protected eyeLabel(eye: EyeState | FolderEyeState): string {
    if (eye.state === 'locked') return LOCK_TOOLTIP[eye.reason];
    if (eye.state === 'mixed') return 'Show all in history (V)';
    return eye.state === 'off' ? 'Show in history (V)' : 'Hide from history (V)';
  }
  protected readonly LEAF_OFFSET = LEAF_OFFSET;
  protected activeDomId(): string | null {
    const index = this.tree.rows().findIndex((row) => row.node.id === this.tree.active());
    return index < 0 ? null : `branch-tree-row-${index}`;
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
