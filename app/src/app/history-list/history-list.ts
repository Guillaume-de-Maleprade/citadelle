import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';

import { Commit, HistoryScope, RefChip, WorkingDirCounts } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { shownChips } from './chip-fold';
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
import { fullDate, rowDate } from './row-date';
import { workingDirLabel } from './working-dir-label';

/** How close to the end, in pixels, scrolling asks for the next page. */
const LOAD_MORE_MARGIN = 600;
/** The gap between the items of a row's second line, as its styles set it. */
const CHIP_GAP = 4;
/** The `⑂ +N` pill's width until one is measured. */
const PILL_WIDTH = 40;

/**
 * The history list pane (spec §14): the working-directory row pinned first,
 * then the commits of the history scope, paged as the user scrolls. Each
 * row has two lines: the subject and file count, then the author and the
 * ref chips, or the date when there are none.
 */
@Component({
  selector: 'app-history-list',
  host: {
    'data-ui': 'history',
    tabindex: '0',
    role: 'listbox',
    'aria-label': 'History',
    'aria-multiselectable': 'true',
    '(keydown)': 'onKey($event)',
    '(scroll)': 'onScroll()',
  },
  template: `
    @if (scope(); as scope) {
      @if (scope.kind === 'branch') {
        <div class="viewing">
          Viewing
          <code>{{ scope.name.replace('refs/heads/', '').replace('refs/remotes/', '') }}</code>
          <button type="button" aria-label="Return to HEAD history" (click)="clearScope.emit()">
            ×
          </button>
        </div>
      }
    }
    <div
      class="row working"
      role="option"
      data-ui="history-row"
      aria-label="Working directory"
      [attr.data-ui-selected]="isSelected(selection(), WORKING_DIR) ? '' : null"
      [attr.data-row]="WORKING_DIR"
      [attr.aria-selected]="isSelected(selection(), WORKING_DIR)"
      [class.selected]="isSelected(selection(), WORKING_DIR)"
      (click)="onClick($event, WORKING_DIR)"
      (contextmenu)="onMenu($event, WORKING_DIR)"
    >
      <div class="line">
        <span class="subject" [class.clean]="clean()">{{ countsLabel() }}</span>
      </div>
      <div class="line">
        <span class="author">Commit Changes</span>
      </div>
    </div>
    @for (commit of commits(); track commit.sha; let row = $index) {
      <div
        class="row"
        role="option"
        data-ui="history-row"
        [title]="commit.sha"
        [attr.data-ui-selected]="isSelected(selection(), row) ? '' : null"
        [attr.data-row]="row"
        [attr.data-sha]="commit.sha"
        [attr.aria-selected]="isSelected(selection(), row)"
        [class.selected]="isSelected(selection(), row)"
        (click)="onClick($event, row)"
        (contextmenu)="onMenu($event, row)"
      >
        <div class="line">
          <span class="subject" [class.head]="commit.head" (mouseenter)="titleIfCut($event)">
            {{ commit.subject }}
          </span>
          @if (commit.files) {
            <span
              class="badge"
              data-ui="file-count"
              [title]="commit.files === 1 ? '1 file changed' : commit.files + ' files changed'"
            >
              {{ commit.files }}
            </span>
          }
        </div>
        <div class="line">
          <span class="author">{{ commit.authorName }}</span>
          @if (commit.refs.length) {
            <span class="chips">
              @for (ref of commit.refs; track ref.kind + ref.name) {
                <span
                  class="chip {{ ref.kind }}"
                  data-ui="ref-chip"
                  [class.current]="ref.kind === 'local' && ref.head"
                  [attr.data-ui-current]="ref.kind === 'local' && ref.head ? '' : null"
                  (contextmenu)="onRefMenu($event, row, ref)"
                >
                  {{ ref.name }}
                </span>
              }
              <span class="chip more" data-ui="chip-pill" hidden></span>
            </span>
          } @else {
            <span class="date" [title]="fullDate(commit.authorTime, config.dateStyle())">
              {{ rowDate(commit.authorTime, now(), config.dateStyle()) }}
            </span>
          }
        </div>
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
    .viewing {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      color: var(--accent);
      background: var(--accent-soft);
    }
    .viewing button {
      margin-left: auto;
      border: 0;
      background: transparent;
      color: inherit;
      cursor: pointer;
    }
    :host {
      display: block;
      overflow: auto;
      outline: none;
      user-select: none;
    }
    .row {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 1px;
      height: var(--row);
      box-sizing: border-box;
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
    .line {
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      overflow: hidden;
    }
    .subject {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .subject.head {
      font-weight: 650;
    }
    .subject.clean {
      color: var(--muted);
    }
    .author {
      flex: 0 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--muted);
      font-style: italic;
      font-size: 12px;
    }
    .chips {
      display: flex;
      gap: 4px;
      flex: none;
      margin-left: auto;
    }
    .chip {
      flex: none;
      padding: 0 6px;
      border: 1px solid var(--line);
      border-radius: 4px;
      font-size: 11px;
      line-height: 17px;
      background: var(--panel2);
      color: var(--accent);
    }
    .chip[hidden] {
      display: none;
    }
    .chip.local {
      border-left: 3px solid var(--accent);
    }
    .chip.local.current {
      border-color: var(--accent);
      background: var(--accent);
      color: var(--on-accent);
      font-weight: 700;
    }
    .chip.remote,
    .chip.more {
      color: var(--muted);
    }
    .chip.tag {
      color: var(--warn);
    }
    .badge {
      flex: none;
      padding: 0 5px;
      border-radius: 4px;
      font-size: 11px;
      background: var(--panel2);
      color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .date {
      flex: none;
      margin-left: auto;
      color: var(--muted);
      font-style: italic;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    .note {
      padding: 16px;
      color: var(--muted);
    }
  `,
})
export class HistoryList {
  readonly scope = input<HistoryScope>({ kind: 'head' });
  readonly clearScope = output<void>();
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
  protected readonly rowDate = rowDate;
  protected readonly fullDate = fullDate;
  protected readonly config = inject(ConfigStore);
  /** Read again with every new list, so "today" moves on past midnight. */
  protected readonly now = computed(() => {
    this.commits();
    return Math.floor(Date.now() / 1000);
  });
  protected readonly countsLabel = computed(() => workingDirLabel(this.counts()));
  protected readonly clean = computed(() => {
    const counts = this.counts();
    return counts !== null && counts.unstaged + counts.staged === 0;
  });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /**
   * The top visible commit and its distance from the top of the view: when
   * the commits are read again, it stays put and new commits appear above
   * it without a jump (spec §23.4).
   */
  private anchor: { sha: string; offset: number } | null = null;
  private readonly chipWidths = new WeakMap<HTMLElement, number>();
  /** The pill's width, measured once one shows. */
  private pillWidth = PILL_WIDTH;

  constructor() {
    afterRenderEffect(() => {
      this.commits();
      untracked(() => {
        this.restoreAnchor();
        this.recordAnchor();
      });
    });
    afterRenderEffect(() => {
      this.commits();
      untracked(() => this.foldChips());
    });
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => this.foldChips());
      observer.observe(this.host);
      inject(DestroyRef).onDestroy(() => observer.disconnect());
    }
    // Keep the row the keys move from in view.
    afterRenderEffect(() => {
      const cursor = this.selection().cursor;
      this.host.querySelector(`[data-row="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
    });
  }

  /** A cut subject shows in full in its tooltip; a whole one leaves the row's SHA. */
  protected titleIfCut(event: MouseEvent): void {
    const subject = event.target as HTMLElement;
    if (subject.scrollWidth > subject.clientWidth) subject.title = subject.textContent!.trim();
    else subject.removeAttribute('title');
  }

  /**
   * Hides the chips line 2 has no room for behind the `⑂ +N` pill (spec
   * §14). Reads every width first, then writes, so the pane lays out once.
   */
  private foldChips(): void {
    const plans = [...this.host.querySelectorAll<HTMLElement>('.chips')].map((box) => {
      const line = box.parentElement!;
      const chips = [...box.querySelectorAll<HTMLElement>('[data-ui~="ref-chip"]')];
      const pill = box.querySelector<HTMLElement>('[data-ui~="chip-pill"]')!;
      if (!pill.hidden && pill.offsetWidth) this.pillWidth = pill.offsetWidth;
      const shown = shownChips({
        line: line.clientWidth - 1,
        author: line.querySelector<HTMLElement>('.author')!.scrollWidth,
        chips: chips.map((chip) => this.chipWidth(chip)),
        pill: this.pillWidth,
        gap: CHIP_GAP,
      });
      return { chips, pill, shown };
    });
    for (const { chips, pill, shown } of plans) {
      chips.forEach((chip, i) => (chip.hidden = i >= shown));
      const folded = chips.slice(shown);
      pill.hidden = folded.length === 0;
      pill.textContent = `⑂ +${folded.length}`;
      pill.title = folded.map((chip) => chip.textContent!.trim()).join(', ');
    }
  }

  /** A chip's width, kept from when it last showed. */
  private chipWidth(chip: HTMLElement): number {
    if (!chip.hidden) this.chipWidths.set(chip, chip.offsetWidth);
    return this.chipWidths.get(chip) ?? 0;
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
    if (event.key === 'Escape' && this.scope().kind === 'branch') {
      event.preventDefault();
      this.clearScope.emit();
      return;
    }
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

  private restoreAnchor(): void {
    if (!this.anchor) return;
    const row = this.host.querySelector<HTMLElement>(`[data-sha="${this.anchor.sha}"]`);
    if (row) this.host.scrollTop = row.offsetTop - this.anchor.offset;
  }

  /** Finds the first commit row below the pinned working-directory row. */
  private recordAnchor(): void {
    const rows = this.host.querySelectorAll<HTMLElement>('[data-sha]');
    if (rows.length === 0) {
      this.anchor = null;
      return;
    }
    const pinned = this.host.querySelector<HTMLElement>('.working')?.offsetHeight ?? 0;
    const top = this.host.scrollTop + pinned;
    let low = 0;
    let high = rows.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      const row = rows[mid];
      if (row.offsetTop + row.offsetHeight <= top) low = mid + 1;
      else high = mid;
    }
    const row = rows[low];
    this.anchor = { sha: row.dataset['sha']!, offset: row.offsetTop - this.host.scrollTop };
  }

  protected onScroll(): void {
    this.recordAnchor();
    const { scrollTop, clientHeight, scrollHeight } = this.host;
    if (!this.complete() && scrollTop + clientHeight >= scrollHeight - LOAD_MORE_MARGIN) {
      this.loadMore.emit();
    }
  }
}
