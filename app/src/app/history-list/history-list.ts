import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';

import { Commit, HistoryScope, RefChip, WorkingDirCounts } from '../commands/commands';
import { ConfigStore } from '../config-store';
import { LayoutStore } from '../layout-store';
import { TooltipStore } from '../tooltip/tooltip-store';
import { Tooltip } from '../tooltip/tooltip';
import { HistoryScopeView } from './history-scope';
import { Glow, RowGraphView } from './row-graph';
import { shownChips } from './chip-fold';
import {
  Frame,
  RowGraph,
  graphWidth,
  laneColor,
  lanesIn,
  rowGraph,
  workingPath,
  workingViewBox,
} from './graph-paths';
import { ColumnName, TABLE_ROW_HEIGHT, tableColumns } from './history-columns';
import { HistoryHeader } from './history-header';
import { GraphRow, MergeState } from './lane-layout';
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
import { RowRange, rowWindow } from './row-window';
import { workingDirLabel } from './working-dir-label';

/** How close to the end, in pixels, scrolling asks for the next page. */
const LOAD_MORE_MARGIN = 600;
/** A stacked history row's height in px (`--row`) until a rendered row is measured. */
const HISTORY_ROW_HEIGHT = 61;
/** In the table style, the room the subject keeps before chips fold (#230). */
const TABLE_SUBJECT_MIN = 80;
/** The rows rendered above and below the view (#129). */
const OVERSCAN = 20;
/** The gap between the items of a row's second line, as its styles set it. */
const CHIP_GAP = 4;
/** The `⑂ +N` pill's width until one is measured. */
const PILL_WIDTH = 40;
/** The keys that toggle the selected merge (spec §22.2), by the state each acts on. */
const MERGE_KEYS: Partial<Record<string, MergeState>> = {
  ArrowRight: 'collapsed',
  ArrowLeft: 'expanded',
};

/**
 * The history list pane (spec §14): the working-directory row pinned first,
 * then the commits of the history scope, paged as the user scrolls. In the
 * stacked style each row has two lines: the subject and file count, then
 * the author and the ref chips, or the date when there are none. In the
 * table style (#230) each row is one line in resizable columns under a
 * header row: Graph | Description | Author | Date | Commit.
 */
@Component({
  selector: 'app-history-list',
  imports: [HistoryHeader, HistoryScopeView, NgTemplateOutlet, RowGraphView, Tooltip],
  host: {
    '[class.table]': 'table()',
    '[style.--table-width.px]': 'table() ? tableWidth() : null',
    'data-ui': 'history',
    tabindex: '0',
    role: 'listbox',
    'aria-label': 'History',
    'aria-multiselectable': 'true',
    '(keydown)': 'onKey($event)',
  },
  templateUrl: './history-list.html',
  styleUrl: './history-list.css',
})
export class HistoryList {
  readonly scope = input<HistoryScope>({ kind: 'head' });
  /** Leaving a viewed branch: back to HEAD or all branches, whichever is kept. */
  readonly clearScope = output<void>();
  /** The eye toggle at the top of the list: show all branches, or HEAD only. */
  readonly allBranches = output<boolean>();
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
  protected readonly laneColor = laneColor;
  protected readonly isSelected = isSelected;
  protected readonly config = inject(ConfigStore);
  private readonly layout = inject(LayoutStore);
  protected readonly tips = inject(TooltipStore);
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

  /** One-line rows in columns under a header row (#230), or the stacked two-line rows. */
  protected readonly table = computed(() => this.config.historyStyle() === 'table');
  /** The table's columns at their saved widths; no Graph column with the graph off. */
  protected readonly columns = computed(() =>
    tableColumns(this.layout.layout().historyColumns, !!this.graph()),
  );
  protected readonly widths = computed(
    () =>
      Object.fromEntries(this.columns().map((column) => [column.name, column.width])) as Record<
        ColumnName,
        number
      >,
  );
  /** The table's width: wider than the pane, it scrolls sideways, header included. */
  protected readonly tableWidth = computed(() =>
    this.columns().reduce((total, column) => total + column.width, 0),
  );

  /** The drawings kept per row while the frame stays, so a new page only draws its own rows. */
  private drawn = new WeakMap<GraphRow, RowGraph>();
  /** The frame the kept drawings were made in. */
  private drawnFrame = '';
  /**
   * The frame every row is drawn in, `null` for each row's own lanes: in the
   * table, the Graph column's width sets the lanes shown (#230); with a fixed
   * graph width, the widest loaded row does.
   */
  private readonly frame = computed<(Frame & { columns: number }) | null>(() => {
    if (this.table()) {
      const width = this.widths().graph ?? 0;
      const cap = lanesIn(width);
      return { columns: cap, cap, width, height: TABLE_ROW_HEIGHT };
    }
    if (this.config.graphWidth() !== 'fixed') return null;
    const rows = this.graph() ?? [];
    return { columns: rows.reduce((most, row) => Math.max(most, row.width), 1) };
  });
  /** Each row's drawing, `null` with the graph off (spec §14). */
  protected readonly graphs = computed(() => {
    const rows = this.graph();
    if (!rows) return null;
    const frame = this.frame();
    const key = JSON.stringify(frame);
    if (key !== this.drawnFrame) this.drawn = new WeakMap();
    this.drawnFrame = key;
    return rows.map((row) => {
      let drawing = this.drawn.get(row);
      if (!drawing) {
        drawing = rowGraph(row, frame?.columns ?? row.width, frame ?? {});
        this.drawn.set(row, drawing);
      }
      return drawing;
    });
  });
  /**
   * The working-directory row's column: lane 0 alone, as wide as the others
   * when fixed, or the Graph column in the table.
   */
  protected readonly workingWidth = computed(() => {
    if (this.table()) return this.widths().graph ?? 0;
    return this.config.graphWidth() === 'fixed'
      ? (this.graphs()?.[0]?.width ?? graphWidth(1))
      : graphWidth(1);
  });
  /** The working-directory row's dashed line down to HEAD, at the row's height. */
  protected readonly workingBox = computed(() =>
    this.table() ? workingViewBox(TABLE_ROW_HEIGHT) : workingViewBox(),
  );
  protected readonly workingLine = computed(() =>
    this.table() ? workingPath(TABLE_ROW_HEIGHT) : workingPath(),
  );
  /** The colour of the graph lane under the mouse. */
  protected readonly hoverColor = signal<number | null>(null);
  /** What glows, from `[settings] graph_glow` (#135). */
  protected readonly glow = computed<Glow>(() => {
    const glow = this.config.graphGlow();
    if (glow === 'all') return 'all';
    if (glow === 'hover') return this.hoverColor();
    if (glow !== 'selected') return null;
    const cursor = this.selection().cursor;
    // The working-directory row leads down lane 0.
    return cursor === WORKING_DIR ? 0 : (this.graph()?.[cursor]?.color ?? null);
  });
  /** HEAD is in the list, on lane 0: a dashed line leads down to it. */
  protected readonly headBelow = computed(
    () => this.scope().kind !== 'branch' && this.commits().some((commit) => commit.head),
  );

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /**
   * The commit rows in the DOM (#129): those in view plus an overscan, with
   * spacers above and below standing in for the rest. Rows have one fixed
   * height, so a row's index gives its offset.
   */
  protected readonly range = signal<RowRange>({ start: 0, end: OVERSCAN });
  protected readonly rowHeight = signal(HISTORY_ROW_HEIGHT);
  protected readonly shown = computed(() =>
    this.commits().slice(this.range().start, this.range().end),
  );
  /** The rows below the window. */
  protected readonly after = computed(() => Math.max(0, this.commits().length - this.range().end));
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
        this.updateWindow();
      });
    });
    // A new style has its own row height: seed it, then measure a rendered row.
    afterRenderEffect(() => {
      const seed = this.table() ? TABLE_ROW_HEIGHT : HISTORY_ROW_HEIGHT;
      untracked(() => {
        this.rowHeight.set(seed);
        this.updateWindow();
      });
    });
    // Rows entering the window, and resized columns, fold their chips.
    afterRenderEffect(() => {
      this.commits();
      this.range();
      this.columns();
      this.table();
      untracked(() => this.foldChips());
    });
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => {
        this.updateWindow();
        this.foldChips();
      });
      observer.observe(this.host);
      inject(DestroyRef).onDestroy(() => observer.disconnect());
    }
    // Keep the row the keys move from in view.
    afterRenderEffect(() => {
      const cursor = this.selection().cursor;
      untracked(() => this.scrollToRow(cursor));
    });
  }

  /** A cut subject shows in full in its tooltip; a whole one leaves the row's SHA. */
  protected tipIfCut(event: MouseEvent): void {
    const subject = event.target as HTMLElement;
    if (subject.scrollWidth > subject.clientWidth)
      this.tips.hover(subject, subject.textContent!.trim());
  }

  /**
   * Hides the chips line 2 (in the table, the Description cell) has no room
   * for behind the `⑂ +N` pill (spec §14). Reads every width first, then
   * writes, so the pane lays out once.
   */
  private foldChips(): void {
    const plans = [...this.host.querySelectorAll<HTMLElement>('.chips')].map((box) => {
      const line = box.parentElement!;
      const chips = [...box.querySelectorAll<HTMLElement>('[data-ui~="ref-chip"]')];
      const pill = box.querySelector<HTMLElement>('[data-ui~="chip-pill"]')!;
      if (!pill.hidden && pill.offsetWidth) this.pillWidth = pill.offsetWidth;
      const shown = shownChips({
        line: line.clientWidth - 1,
        author: this.reserved(line),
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
      pill.dataset['tip'] = folded.map((chip) => chip.textContent!.trim()).join(', ');
    }
  }

  /**
   * The room a chip line keeps for the rest: the author's full name in the
   * stacked style; in the table, some subject and the file-count badge.
   */
  private reserved(line: HTMLElement): number {
    const author = line.querySelector<HTMLElement>('.author');
    if (author) return author.scrollWidth;
    const badge = line.querySelector<HTMLElement>('.badge');
    return TABLE_SUBJECT_MIN + (badge ? CHIP_GAP + badge.offsetWidth : 0);
  }

  /** A chip's width, kept from when it last showed. */
  private chipWidth(chip: HTMLElement): number {
    if (!chip.hidden) this.chipWidths.set(chip, chip.offsetWidth);
    return this.chipWidths.get(chip) ?? 0;
  }

  /** The Viewing chip's ✕ or Esc: all branches turn off; a viewed branch is left. */
  protected leaveScope(): void {
    if (this.scope().kind === 'all') this.allBranches.emit(false);
    else this.clearScope.emit();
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
    if (event.key === 'Escape' && this.scope().kind !== 'head') {
      event.preventDefault();
      this.leaveScope();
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

  /** Where the first commit row starts in the scrolling content (`:host` is positioned). */
  private listTop(): number {
    return this.host.querySelector<HTMLElement>('.spacer.before')?.offsetTop ?? 0;
  }

  /** Where commit row `index` starts in the scrolling content, rendered or not. */
  private rowTop(index: number): number {
    return this.listTop() + index * this.rowHeight();
  }

  /** The pinned header and working-directory rows' height: they cover the rows under them. */
  private pinned(): number {
    const height = (selector: string) =>
      this.host.querySelector<HTMLElement>(selector)?.offsetHeight ?? 0;
    return height('app-history-header') + height('.working');
  }

  /** Renders the rows the view now shows. */
  private updateWindow(): void {
    const measured = this.host.querySelector<HTMLElement>('[data-sha]')?.offsetHeight;
    if (measured) this.rowHeight.set(measured);
    const next = rowWindow({
      scrollTop: this.host.scrollTop,
      viewport: this.host.clientHeight,
      listTop: this.listTop(),
      rowHeight: this.rowHeight(),
      count: this.commits().length,
      overscan: OVERSCAN,
      current: this.range(),
    });
    const current = this.range();
    if (next.start !== current.start || next.end !== current.end) this.range.set(next);
  }

  /**
   * Scrolls a commit row just into view below the pinned row, by its index,
   * since it may not be rendered yet. The working-directory row is always in view.
   */
  private scrollToRow(row: Row): void {
    if (row === WORKING_DIR) return;
    const height = this.rowHeight();
    const top = this.rowTop(row);
    const { scrollTop, clientHeight } = this.host;
    const pinned = this.pinned();
    if (top < scrollTop + pinned) this.host.scrollTop = top - pinned;
    else if (top + height > scrollTop + clientHeight) {
      this.host.scrollTop = top + height - clientHeight;
    } else return;
    this.updateWindow();
  }

  private restoreAnchor(): void {
    if (!this.anchor) return;
    const { sha, offset } = this.anchor;
    const index = this.commits().findIndex((commit) => commit.sha === sha);
    if (index >= 0) this.host.scrollTop = this.rowTop(index) - offset;
  }

  /** Finds the first commit row below the pinned working-directory row, by index. */
  private recordAnchor(): void {
    const commits = this.commits();
    if (commits.length === 0) {
      this.anchor = null;
      return;
    }
    const { scrollTop } = this.host;
    const below = Math.floor((scrollTop + this.pinned() - this.listTop()) / this.rowHeight());
    const index = Math.min(commits.length - 1, Math.max(0, below));
    this.anchor = { sha: commits[index].sha, offset: this.rowTop(index) - scrollTop };
  }

  private onScroll(): void {
    this.recordAnchor();
    this.updateWindow();
    const { scrollTop, clientHeight, scrollHeight } = this.host;
    if (!this.complete() && scrollTop + clientHeight >= scrollHeight - LOAD_MORE_MARGIN) {
      this.loadMore.emit();
    }
  }
}
