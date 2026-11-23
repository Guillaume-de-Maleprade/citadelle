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
  RowGraph,
  WORKING_PATH,
  WORKING_VIEW_BOX,
  graphWidth,
  laneColor,
  rowGraph,
} from './graph-paths';
import { GraphRow } from './lane-layout';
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
/** The keys that toggle the selected merge (spec §22.2), by the state each acts on. */
const MERGE_KEYS: Partial<Record<string, 'collapsed' | 'expanded'>> = {
  ArrowRight: 'collapsed',
  ArrowLeft: 'expanded',
};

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
  },
  template: `
    <div class="scope" data-ui="history-scope">
      @switch (scope().kind) {
        @case ('head') {
          <span class="head-scope">HEAD</span>
        }
        @default {
          <span class="viewing">
            {{ viewingLabel() }}
            @if (viewedBranch(); as branch) {
              <code>{{ branch }}</code>
            }
            <button type="button" aria-label="Return to HEAD history" (click)="clearScope.emit()">
              ×
            </button>
          </span>
        }
      }
      <button
        type="button"
        class="all"
        [attr.aria-pressed]="scope().kind === 'all'"
        (click)="scope().kind === 'all' ? clearScope.emit() : viewAll.emit()"
      >
        All branches
      </button>
    </div>
    <div
      class="row working"
      role="option"
      data-ui="history-row"
      aria-label="Working directory"
      [attr.data-ui-selected]="isSelected(selection(), WORKING_DIR) ? '' : null"
      [attr.data-row]="WORKING_DIR"
      [attr.aria-selected]="isSelected(selection(), WORKING_DIR)"
      [class.selected]="isSelected(selection(), WORKING_DIR)"
      [class.graphed]="!!graphs()"
      (click)="onClick($event, WORKING_DIR)"
      (contextmenu)="onMenu($event, WORKING_DIR)"
    >
      @if (graphs()) {
        <div class="graph" data-ui="history-graph" [style.width.px]="workingWidth()">
          @if (headBelow()) {
            <svg class="lanes" [attr.viewBox]="WORKING_VIEW_BOX" preserveAspectRatio="none">
              <path class="dashed" [attr.d]="WORKING_PATH" />
            </svg>
          }
          <span class="square"></span>
        </div>
      }
      <div class="body">
        <div class="line">
          <span class="subject" [class.clean]="clean()">{{ countsLabel() }}</span>
        </div>
        <div class="line">
          <span class="author">Commit Changes</span>
        </div>
      </div>
    </div>
    @for (commit of commits(); track commit.sha; let row = $index) {
      @let drawing = graphs()?.[row];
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
        [class.graphed]="!!drawing"
        [style.--stripe]="drawing ? laneColor(drawing.color) : null"
        (click)="onClick($event, row)"
        (contextmenu)="onMenu($event, row)"
      >
        @if (drawing) {
          <div class="graph" data-ui="history-graph" [style.width.px]="drawing.width">
            <svg class="lanes" [attr.viewBox]="drawing.viewBox" preserveAspectRatio="none">
              @for (stroke of drawing.strokes; track $index) {
                <path
                  [attr.d]="stroke.d"
                  [class.dashed]="stroke.dashed"
                  [style.stroke]="laneColor(stroke.color)"
                />
              }
            </svg>
            @if (drawing.fades.length) {
              <svg class="fades" [attr.viewBox]="drawing.viewBox" preserveAspectRatio="none">
                @for (stroke of drawing.fades; track $index) {
                  <path [attr.d]="stroke.d" [style.stroke]="laneColor(stroke.color)" />
                }
              </svg>
            }
            @if (drawing.dot; as dot) {
              <span
                class="dot"
                data-ui="graph-dot"
                [class.merge]="dot.merge"
                [class.collapsed]="dot.collapse === 'collapsed'"
                [attr.data-ui-collapsed]="dot.collapse === 'collapsed' ? '' : null"
                [attr.title]="
                  dot.collapse
                    ? dot.collapse === 'collapsed'
                      ? 'Expand merge'
                      : 'Collapse merge'
                    : null
                "
                [style.left.px]="dot.x"
                [style.color]="laneColor(dot.color)"
                (click)="dot.collapse && onDot($event, commit.sha, dot.collapse)"
              ></span>
            }
          </div>
        }
        <div class="body">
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
              @let date = dates()[row];
              <span class="date" [title]="date.full">{{ date.short }}</span>
            }
          </div>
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
  styleUrl: './history-list.css',
})
export class HistoryList {
  readonly scope = input<HistoryScope>({ kind: 'head' });
  readonly clearScope = output<void>();
  /** The All branches toggle at the top of the list. */
  readonly viewAll = output<void>();
  readonly commits = input.required<readonly Commit[]>();
  /** The graph's rows, one per commit; `null` with the graph off. */
  readonly graph = input<readonly GraphRow[] | null>(null);
  readonly counts = input.required<WorkingDirCounts | null>();
  readonly selection = input.required<HistorySelection>();
  /** True once every commit of the scope is loaded. */
  readonly complete = input.required<boolean>();

  readonly selectionChange = output<HistorySelection>();
  /** Scrolling neared the end of the loaded commits. */
  readonly loadMore = output<void>();
  /** A merge's dot, or → / ← on its row: expand (`open`) or collapse it (spec §14). */
  readonly mergeOpen = output<{ sha: string; open: boolean }>();
  /** Enter: focus moves into the commit details (spec §14). */
  readonly openDetails = output<void>();
  /** Right-click on a row: its `commit` or `working` menu (spec §6.2). */
  readonly rowMenu = output<{ event: MouseEvent; row: Row }>();
  /** Right-click on a ref chip of a row. */
  readonly refMenu = output<{ event: MouseEvent; row: Row; ref: RefChip }>();

  protected readonly WORKING_DIR = WORKING_DIR;
  protected readonly WORKING_VIEW_BOX = WORKING_VIEW_BOX;
  protected readonly WORKING_PATH = WORKING_PATH;
  protected readonly laneColor = laneColor;
  protected readonly isSelected = isSelected;
  protected readonly config = inject(ConfigStore);
  /**
   * Each row's date and its tooltip, formatted once per list rather than on
   * every check of the view; "today" is read again with every new list, so
   * it moves on past midnight.
   */
  protected readonly dates = computed(() => {
    const style = this.config.dateStyle();
    const now = Math.floor(Date.now() / 1000);
    return this.commits().map((commit) => ({
      short: rowDate(commit.authorTime, now, style),
      full: fullDate(commit.authorTime, style),
    }));
  });
  protected readonly countsLabel = computed(() => workingDirLabel(this.counts()));
  protected readonly clean = computed(() => {
    const counts = this.counts();
    return counts !== null && counts.unstaged + counts.staged === 0;
  });

  protected readonly viewingLabel = computed(() =>
    this.scope().kind === 'all' ? 'Viewing all branches' : 'Viewing',
  );
  protected readonly viewedBranch = computed(() => {
    const scope = this.scope();
    return scope.kind === 'branch'
      ? scope.name.replace('refs/heads/', '').replace('refs/remotes/', '')
      : null;
  });

  /** The drawings kept per row while the column width stays, so a new page only draws its own rows. */
  private drawn = new WeakMap<GraphRow, RowGraph>();
  /** The lanes of the fixed-width column the drawings were made for; 0 for per-row widths. */
  private drawnColumns = 0;
  /** Each row's drawing, `null` with the graph off (spec §14). */
  protected readonly graphs = computed(() => {
    const rows = this.graph();
    if (!rows) return null;
    const columns =
      this.config.graphWidth() === 'fixed'
        ? rows.reduce((most, row) => Math.max(most, row.width), 1)
        : 0;
    if (columns !== this.drawnColumns) this.drawn = new WeakMap();
    this.drawnColumns = columns;
    return rows.map((row) => {
      let drawing = this.drawn.get(row);
      if (!drawing) {
        drawing = rowGraph(row, columns || row.width);
        this.drawn.set(row, drawing);
      }
      return drawing;
    });
  });
  /** The working-directory row's column: lane 0 alone, or as wide as the others when fixed. */
  protected readonly workingWidth = computed(() =>
    this.config.graphWidth() === 'fixed'
      ? (this.graphs()?.[0]?.width ?? graphWidth(1))
      : graphWidth(1),
  );
  /** HEAD is in the list, on lane 0: a dashed line leads down to it. */
  protected readonly headBelow = computed(
    () => this.scope().kind !== 'branch' && this.commits().some((commit) => commit.head),
  );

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
    // Listened to outside the template, so scrolling checks no view.
    const onScroll = () => this.onScroll();
    this.host.addEventListener('scroll', onScroll, { passive: true });
    inject(DestroyRef).onDestroy(() => this.host.removeEventListener('scroll', onScroll));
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

  /** A merge's dot toggles it, and selects nothing. */
  protected onDot(event: MouseEvent, sha: string, collapse: 'collapsed' | 'expanded'): void {
    event.stopPropagation();
    this.mergeOpen.emit({ sha, open: collapse === 'collapsed' });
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
    if (event.key === 'Escape' && this.scope().kind !== 'head') {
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
    // → expands the one selected merge, ← collapses it.
    const from = MERGE_KEYS[event.key];
    const collapse = this.graph()?.[selection.cursor]?.collapse;
    if (next) {
      event.preventDefault();
      this.selectionChange.emit(next);
    } else if (from && collapse === from && selection.rows.size === 1 && !event.shiftKey) {
      event.preventDefault();
      this.mergeOpen.emit({
        sha: this.commits()[selection.cursor].sha,
        open: from === 'collapsed',
      });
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

  private onScroll(): void {
    this.recordAnchor();
    const { scrollTop, clientHeight, scrollHeight } = this.host;
    if (!this.complete() && scrollTop + clientHeight >= scrollHeight - LOAD_MORE_MARGIN) {
      this.loadMore.emit();
    }
  }
}
