import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
} from '@angular/core';

import { Commit, RefChip, WorkingDirCounts } from '../commands/commands';
import { absoluteDate, relativeTime } from '../relative-time';
import {
  HistorySelection,
  Row,
  WORKING_DIR,
  click,
  extendBy,
  extendTo,
  isSelected,
  jumpTo,
  moveBy,
  toggle,
} from './history-selection';
import { workingDirLabel } from './working-dir-label';

/** How close to the end, in pixels, scrolling asks for the next page. */
const LOAD_MORE_MARGIN = 600;

/**
 * The history list pane (spec §14): the working-directory row pinned first,
 * then the commits of the history scope, paged as the user scrolls.
 */
@Component({
  selector: 'app-history-list',
  host: {
    tabindex: '0',
    role: 'listbox',
    'aria-label': 'History',
    'aria-multiselectable': 'true',
    '(keydown)': 'onKey($event)',
    '(scroll)': 'onScroll()',
  },
  template: `
    <div
      class="row working"
      role="option"
      [attr.data-row]="WORKING_DIR"
      [attr.aria-selected]="isSelected(selection(), WORKING_DIR)"
      [class.selected]="isSelected(selection(), WORKING_DIR)"
      (click)="onClick($event, WORKING_DIR)"
      (contextmenu)="onMenu($event, WORKING_DIR)"
    >
      <span class="dot" aria-hidden="true">●</span>
      <span class="subject">Working directory</span>
      <span class="counts">{{ countsLabel() }}</span>
    </div>
    @for (commit of commits(); track commit.sha; let row = $index) {
      <div
        class="row"
        role="option"
        [attr.data-row]="row"
        [attr.aria-selected]="isSelected(selection(), row)"
        [class.selected]="isSelected(selection(), row)"
        (click)="onClick($event, row)"
        (contextmenu)="onMenu($event, row)"
      >
        <span class="subject">{{ commit.subject }}</span>
        @for (ref of commit.refs; track ref.kind + ref.name) {
          <span
            class="chip {{ ref.kind }}"
            [class.head]="ref.kind === 'local' && ref.head"
            (contextmenu)="onRefMenu($event, row, ref)"
          >
            {{ ref.name }}
          </span>
        }
        <span class="author">{{ commit.authorName }}</span>
        <span class="date" [title]="absoluteDate(commit.authorTime)">
          {{ relativeTime(commit.authorTime, now) }}
        </span>
        <span class="sha" [title]="commit.sha">{{ commit.sha.slice(0, 7) }}</span>
      </div>
    } @empty {
      @if (complete()) {
        <div class="note">No commits yet</div>
      }
    }
    @if (!complete()) {
      <div class="note">Loading…</div>
    }
  `,
  styles: `
    :host {
      display: block;
      overflow: auto;
      outline: none;
      user-select: none;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 8px;
      height: var(--row);
      padding: 0 12px;
      border-bottom: 1px solid var(--line);
      white-space: nowrap;
      cursor: default;
    }
    .row:hover {
      background: var(--panel2);
    }
    .row.selected {
      background: var(--accent-soft);
    }
    :host:focus-visible .row.selected {
      box-shadow: inset 2px 0 0 var(--accent);
    }
    .working {
      position: sticky;
      top: 0;
      z-index: 1;
      background: var(--panel);
    }
    .dot {
      color: var(--accent);
      font-size: 10px;
    }
    .counts {
      flex: none;
      color: var(--muted);
    }
    .subject {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .chip {
      flex: none;
      padding: 1px 8px;
      border-radius: 999px;
      font-size: 11px;
      background: var(--accent-soft);
      color: var(--accent);
    }
    .chip.remote {
      background: var(--panel2);
      color: var(--muted);
    }
    .chip.tag {
      background: var(--warn-soft);
      color: var(--warn);
    }
    .chip.head {
      font-weight: 700;
    }
    .author {
      flex: none;
      width: 140px;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--muted);
    }
    .date {
      flex: none;
      width: 90px;
      color: var(--muted);
    }
    .sha {
      flex: none;
      font-family: var(--mono);
      font-size: 12px;
      color: var(--muted);
    }
    .note {
      padding: 16px;
      color: var(--muted);
    }
  `,
})
export class HistoryList {
  readonly commits = input.required<Commit[]>();
  readonly counts = input.required<WorkingDirCounts | null>();
  readonly selection = input.required<HistorySelection>();
  /** True once every commit of the scope is loaded. */
  readonly complete = input.required<boolean>();

  readonly selectionChange = output<HistorySelection>();
  /** Scrolling neared the end of the loaded commits. */
  readonly loadMore = output<void>();
  /** Enter: focus moves into the commit details (spec §14). */
  readonly openDetails = output<void>();
  /** Right-click on a row: its `commit` or `working` menu (spec §6.2). */
  readonly rowMenu = output<{ event: MouseEvent; row: Row }>();
  /** Right-click on a ref chip of a row. */
  readonly refMenu = output<{ event: MouseEvent; row: Row; ref: RefChip }>();

  protected readonly WORKING_DIR = WORKING_DIR;
  protected readonly isSelected = isSelected;
  protected readonly relativeTime = relativeTime;
  protected readonly absoluteDate = absoluteDate;
  protected readonly now = Math.floor(Date.now() / 1000);
  protected readonly countsLabel = computed(() => workingDirLabel(this.counts()));

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    // Keep the row the keys move from in view.
    afterRenderEffect(() => {
      const cursor = this.selection().cursor;
      this.host.querySelector(`[data-row="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
    });
  }

  protected onClick(event: MouseEvent, row: Row): void {
    const selection = this.selection();
    if (event.shiftKey) this.selectionChange.emit(extendTo(selection, row));
    else if (event.ctrlKey || event.metaKey) this.selectionChange.emit(toggle(selection, row));
    else this.selectionChange.emit(click(row));
  }

  protected onMenu(event: MouseEvent, row: Row): void {
    event.preventDefault();
    this.rowMenu.emit({ event, row });
  }

  protected onRefMenu(event: MouseEvent, row: Row, ref: RefChip): void {
    event.preventDefault();
    event.stopPropagation();
    this.refMenu.emit({ event, row, ref });
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const selection = this.selection();
    const count = this.commits().length;
    const next = (() => {
      switch (event.key) {
        case 'ArrowDown':
          return event.shiftKey ? extendBy(selection, 1, count) : moveBy(selection, 1, count);
        case 'ArrowUp':
          return event.shiftKey ? extendBy(selection, -1, count) : moveBy(selection, -1, count);
        case 'Home':
          return jumpTo('newest', count);
        case 'End':
          return jumpTo('oldest', count);
        default:
          return null;
      }
    })();
    if (next) {
      event.preventDefault();
      this.selectionChange.emit(next);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.openDetails.emit();
    }
  }

  protected onScroll(): void {
    const { scrollTop, clientHeight, scrollHeight } = this.host;
    if (!this.complete() && scrollTop + clientHeight >= scrollHeight - LOAD_MORE_MARGIN) {
      this.loadMore.emit();
    }
  }
}
