import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
} from '@angular/core';

import { DiffLine, FileDiff, Zone } from '../commands/commands';
import { ConfirmButton } from '../confirm/confirm-button';
import { Icon } from '../icon/icon';
import { ConflictTint, conflictTints } from '../operation/conflict-lines';
import { LayoutStore } from '../layout-store';
import { claimMenu } from '../menus/native-menu';
import { LinePoint, LineSide, lineKey } from '../zones/line-selection';
import { binaryLabel } from './binary-label';
import { DiffCollapse } from './collapse';
import { DiffPane } from './diff-pane';
import { WholeFile, hunkHeading } from './hunk-heading';
import { rowLine, showsSplit, splitRows } from './split-rows';
import { highlight } from './syntax';
import { WordToken, lineHighlights, markWords } from './word-highlights';
import { Tooltip } from '../tooltip/tooltip';

interface Row {
  line: DiffLine;
  tokens: WordToken[];
  tint: ConflictTint;
}

const SIDES: readonly LineSide[] = ['removed', 'added'];
/** Split heights in px: every row, and every hunk header (see `.half`, `.head-space`). */
const ROW_HEIGHT = 18;
const HEAD_HEIGHT = 26;
/** Unified hunk header height in px: one 18px line in `.hunk-head`'s padding. */
const UNIFIED_HEAD_HEIGHT = 22;
/** The file header's height in px, the card's borders included (`.head`, `:host`). */
const FILE_HEAD_HEIGHT = 34;
/** The "Show diff" button or binary note under a header, in px (`.show`, `.note`). */
const BODY_NOTE_HEIGHT = 36;

const SIGN: Record<DiffLine['kind'], string> = { context: ' ', added: '+', removed: '−' };

/**
 * One file card (spec §15, shared with the zones in §16): a header with the
 * status letter, path and `+N −M`, then the diff in the Diff view (unified,
 * or split with old on the left and new on the right, unless its pane is
 * too narrow: see `DiffPane`), or the binary sizes,
 * or "Show diff" while a large diff is collapsed. Added, deleted and
 * untracked and conflicted files always show unified. With line wrap on, long lines wrap
 * instead of scrolling sideways.
 *
 * In a zone (spec §16) it also carries the Stage/Unstage buttons on its file
 * and hunk headers, header clicks for file selection, and the gutter for
 * picking lines. In Unstaged, Discard file and Discard hunk / lines sit
 * beside them behind a two-click confirm (spec §16.4).
 */
@Component({
  selector: 'app-file-diff',
  imports: [ConfirmButton, Icon, NgTemplateOutlet, Tooltip],
  host: {
    'data-ui': 'file-diff',
    '[class.picked]': 'selected()',
    '[style.contain-intrinsic-block-size]': "'auto ' + estimate() + 'px'",
    '[attr.data-ui-selected]': "selected() ? '' : null",
    '[attr.data-ui-conflicted]': "conflicts() !== null ? '' : null",
    '[attr.data-focused-hunk]':
      'focusedHunk() === 0 && (collapsed() || file().binary || !file().hunks.length) ? true : null',
  },
  template: `
    <header
      class="head"
      (pointerdown)="hunkFocus.emit(0)"
      [class.conflicted]="conflicts() !== null"
      [class.clickable]="!!zone()"
      (click)="headerClick.emit($event)"
      (contextmenu)="claimMenu($event, headerMenu)"
    >
      <button
        class="fold"
        type="button"
        [attr.aria-expanded]="!collapsed()"
        [attr.aria-label]="collapsed() ? 'Show diff' : 'Hide diff'"
        [disabled]="!!file().binary"
        (click)="$event.stopPropagation(); toggle()"
      >
        <app-icon name="chevron-down" [class.closed]="collapsed()" />
      </button>
      @if (conflicts() !== null) {
        <app-icon name="triangle-alert" />
      }
      <span class="status s-{{ file().status }}" [appTooltip]="statusName()">{{
        file().status
      }}</span>
      <span class="path" [appTooltip]="file().path">
        @if (file().oldPath; as oldPath) {
          <span class="old">{{ oldPath }}</span>
          <span class="arrow">→</span>
          <span class="new">{{ file().path }}</span>
        } @else {
          {{ file().path }}
        }
      </span>
      @if (conflicts() !== null) {
        <span class="conflict-count" [class.ready]="conflicts() === 0">{{
          conflicts() === 0
            ? 'markers gone'
            : conflicts() + (conflicts() === 1 ? ' conflict' : ' conflicts')
        }}</span>
        <button class="act" type="button" (click)="$event.stopPropagation(); openFile.emit()">
          Open file
        </button>
        <button class="act" type="button" (click)="$event.stopPropagation(); markResolved.emit()">
          Mark resolved
        </button>
      }
      @if (untracked()) {
        <span class="tag">untracked</span>
      }
      @if (file().binary; as sizes) {
        <span class="stat">{{ binaryLabel(sizes) }}</span>
      } @else {
        <span class="stat">
          <span class="plus">+{{ file().added }}</span>
          <span class="minus">−{{ file().removed }}</span>
        </span>
      }
      @if (zone() === 'unstaged') {
        <app-confirm-button label="Discard file" (confirmed)="fileDiscard.emit()" />
      }
      @if (zone(); as zone) {
        <button class="act" type="button" (click)="$event.stopPropagation(); fileAction.emit()">
          <app-icon [name]="zone === 'unstaged' ? 'plus' : 'minus'" />
          {{ zone === 'unstaged' ? 'Stage file' : 'Unstage file' }}
        </button>
      }
    </header>
    @if (!file().binary) {
      @if (collapsed()) {
        <button class="show" type="button" (click)="toggle()">
          Show diff · {{ file().added + file().removed }} changed lines
        </button>
      } @else if (file().hunks.length === 0) {
        <div class="note">No content changes</div>
      } @else {
        <div
          class="diff"
          data-ligatures
          role="table"
          [class.split]="split()"
          [class.wrap]="wrap()"
          (copy)="copy($event)"
        >
          @if (split() && !wrap()) {
            <div class="sides">
              @for (side of SIDES; track side) {
                <div
                  class="side {{ side === 'removed' ? 'left' : 'right' }}"
                  (scroll)="syncScroll($event)"
                >
                  <div class="rows">
                    @for (hunk of hunks(); track $index; let h = $index) {
                      <div class="head-space"></div>
                      @for (pair of hunk.pairs; track $index) {
                        <ng-container
                          *ngTemplateOutlet="half; context: { $implicit: pair, hunk, h, side }"
                        />
                      }
                    }
                  </div>
                </div>
              }
              @for (hunk of hunks(); track $index; let h = $index) {
                <ng-container *ngTemplateOutlet="hunkHead; context: { $implicit: hunk, h }" />
              }
            </div>
          } @else if (split()) {
            @for (hunk of hunks(); track $index; let h = $index) {
              <ng-container *ngTemplateOutlet="hunkHead; context: { $implicit: hunk, h }" />
              @for (pair of hunk.pairs; track $index) {
                <div class="pair">
                  @for (side of SIDES; track side) {
                    <ng-container
                      *ngTemplateOutlet="half; context: { $implicit: pair, hunk, h, side }"
                    />
                  }
                </div>
              }
            }
          } @else {
            @for (hunk of hunks(); track $index; let h = $index) {
              <ng-container *ngTemplateOutlet="hunkHead; context: { $implicit: hunk, h }" />
              @for (row of hunk.rows; track $index; let l = $index) {
                <div
                  class="line {{ row.line.kind }}"
                  [class.sel]="isPicked(h, l)"
                  (pointerdown)="hunkFocus.emit(h)"
                  [class.marker]="row.tint === 'marker'"
                  [class.ours]="row.tint === 'ours'"
                  [class.theirs]="row.tint === 'theirs'"
                  role="row"
                >
                  <span
                    class="gutter"
                    [class.pickable]="!!zone() && row.line.kind !== 'context'"
                    (pointerdown)="press($event, h, l, null)"
                    (pointerenter)="zone() && lineDrag.emit({ hunk: h, line: l })"
                  >
                    <span class="num">{{ row.line.oldLine }}</span>
                    <span class="num">{{ row.line.newLine }}</span>
                  </span>
                  <span class="sign">{{ SIGN[row.line.kind] }}</span>
                  <span class="code">
                    @for (token of row.tokens; track $index) {
                      <span class="t-{{ token.kind }}" [class.word-hl]="token.word">{{
                        token.text
                      }}</span>
                    }
                  </span>
                </div>
              }
            }
          }
        </div>
        <ng-template #half let-pair let-hunk="hunk" let-h="h" let-side="side">
          @let index = rowLine(pair, side);
          @let row = rowAt(hunk.rows, index);
          @let at = index ?? pair.left ?? pair.right ?? 0;
          <div
            class="half {{ side === 'removed' ? 'left' : 'right' }} {{
              row ? row.line.kind : 'filler'
            }}"
            role="row"
            [class.sel]="index !== null && isPicked(h, index)"
            (pointerdown)="hunkFocus.emit(h)"
          >
            <span
              class="gutter"
              [class.pickable]="!!zone() && row?.line?.kind === side"
              (pointerdown)="press($event, h, at, side)"
              (pointerenter)="zone() && lineDrag.emit({ hunk: h, line: at })"
            >
              <span class="num">{{
                side === 'removed' ? row?.line?.oldLine : row?.line?.newLine
              }}</span>
            </span>
            <span class="sign">{{ row ? SIGN[row.line.kind] : '' }}</span>
            <span class="code" (pointerdown)="startSelect($event, side)">
              @for (token of row?.tokens ?? []; track $index) {
                <span class="t-{{ token.kind }}" [class.word-hl]="token.word">{{
                  token.text
                }}</span>
              }
            </span>
          </div>
        </ng-template>
        <ng-template #hunkHead let-hunk let-h="h">
          <div
            class="hunk-head"
            role="row"
            [style.top.px]="split() && !wrap() ? hunk.top : null"
            [class.focused]="focusedHunk() === h"
            [attr.data-focused-hunk]="focusedHunk() === h ? true : null"
            (pointerdown)="hunkFocus.emit(h)"
          >
            <span class="hunk-text" [appTooltip]="hunk.header">
              <span class="hunk-range">{{ hunk.heading.label }}</span>
              @if (hunk.heading.context) {
                <span class="hunk-context">{{ hunk.heading.context }}</span>
              }
            </span>
            @if (zone(); as zone) {
              <span class="hunk-acts">
                @if (zone === 'unstaged') {
                  <app-confirm-button
                    [label]="'Discard ' + hunkWhat(h)"
                    (confirmed)="hunkDiscard.emit(h)"
                  />
                }
                <button class="act" type="button" (click)="hunkAction.emit(h)">
                  {{ hunkLabel(zone, h) }}
                </button>
              </span>
            }
          </div>
        </ng-template>
      }
    }
  `,
  styles: `
    :host {
      display: block;
      /* In a scrolling flex column (a zone, the commit details), keep the
         file's full height: overflow: hidden would let flex squash it. */
      flex: none;
      content-visibility: auto;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      overflow: hidden;
    }
    :host(.picked) {
      border-color: var(--accent);
    }
    .head.conflicted {
      background: var(--warn-soft);
      color: var(--warn);
      flex-wrap: wrap;
    }
    .conflict-count {
      color: var(--warn);
      font-size: 12px;
    }
    .conflict-count.ready {
      color: var(--add-text);
    }
    .line.marker {
      background: var(--warn-soft);
      color: var(--warn);
      font-weight: 700;
    }
    .line.marker .code span {
      color: var(--warn);
    }
    .line.ours {
      background: var(--accent-soft);
    }
    .line.theirs {
      background: var(--warn-soft);
    }
    .head.clickable {
      cursor: pointer;
    }
    .tag {
      flex: none;
      padding: 0 6px;
      border-radius: 4px;
      background: var(--accent-soft);
      color: var(--muted);
      font-size: 11px;
    }
    .act {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 8px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--panel);
      color: var(--text);
      font: 12px var(--font);
      cursor: pointer;
    }
    .act:hover {
      border-color: var(--accent);
    }
    app-confirm-button {
      flex: none;
    }
    .hunk-acts {
      display: inline-flex;
      gap: 6px;
      white-space: normal;
    }
    .hunk-head.focused {
      box-shadow: inset 3px 0 var(--accent);
    }
    .head {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      background: var(--panel2);
      white-space: nowrap;
    }
    .fold {
      display: inline-flex;
      padding: 2px;
      border: 0;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
    .fold:disabled {
      visibility: hidden;
    }
    .closed {
      transform: rotate(-90deg);
    }
    .status {
      flex: none;
      width: 18px;
      text-align: center;
      font-family: var(--mono);
      font-weight: 700;
      border-radius: 4px;
      background: var(--accent-soft);
      color: var(--accent);
    }
    .s-A {
      background: var(--add);
      color: var(--add-text);
    }
    .s-D {
      background: var(--del);
      color: var(--del-text);
    }
    .s-R,
    .s-C {
      background: var(--warn-soft);
      color: var(--warn);
    }
    .path {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      font-family: var(--mono);
      font-size: 12px;
    }
    .old {
      color: var(--del-text);
    }
    .new {
      color: var(--add-text);
    }
    .arrow {
      margin: 0 4px;
      color: var(--muted);
    }
    .stat {
      flex: none;
      color: var(--muted);
      font-family: var(--mono);
      font-size: 12px;
    }
    .plus {
      color: var(--add-text);
      margin-right: 6px;
    }
    .minus {
      color: var(--del-text);
    }
    .show {
      display: block;
      width: 100%;
      padding: 10px;
      border: 0;
      border-radius: 0;
      background: transparent;
      color: var(--accent);
      cursor: pointer;
    }
    .show:hover {
      background: var(--panel2);
    }
    .note {
      padding: 8px 12px;
      color: var(--muted);
    }
    .diff {
      overflow-x: auto;
      font: 12px/18px var(--mono);
    }
    .hunk-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 2px 10px;
      background: var(--accent-soft);
      color: var(--muted);
      white-space: pre;
    }
    .line {
      display: flex;
      min-width: max-content;
      white-space: pre;
    }
    .line.added {
      background: var(--add);
    }
    .line.removed {
      background: var(--del);
    }
    .line.sel {
      background: var(--sel);
    }
    .gutter {
      display: flex;
      flex: none;
    }
    .gutter.pickable {
      cursor: pointer;
    }
    .num {
      flex: none;
      width: 44px;
      padding-right: 6px;
      text-align: right;
      color: var(--muted);
      user-select: none;
    }
    .sign {
      flex: none;
      width: 16px;
      text-align: center;
      user-select: none;
    }
    .added .sign {
      color: var(--add-text);
    }
    .removed .sign {
      color: var(--del-text);
    }
    .code {
      padding-right: 12px;
    }
    /* Split (spec §15): two equal columns for the whole file, each a strip
       scrolling sideways, kept in step by syncScroll. Rows and hunk headers have fixed heights, so the
       rows stay aligned and each header sits over the space left for it in
       both columns. */
    .diff.split {
      overflow-x: visible;
    }
    .sides {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
    .head-space {
      height: 26px;
    }
    .sides > .hunk-head {
      position: absolute;
      left: 0;
      right: 0;
      height: 26px;
      box-sizing: border-box;
      overflow: hidden;
    }
    /* Line wrap (spec §15): long lines wrap instead of scrolling. In split,
       each pair of halves shares a row that grows to its taller side. */
    .diff.wrap {
      overflow-x: visible;
    }
    .wrap .line {
      min-width: 0;
    }
    .wrap .code {
      flex: 1;
      min-width: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .pair {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
    .pair > .half {
      height: auto;
      min-height: 18px;
    }
    .pair > .half.right {
      border-left: 1px solid var(--line);
    }
    /* The range in body text, Git's function context muted after it (spec §15). */
    .hunk-range {
      color: var(--text);
    }
    .hunk-context {
      margin-left: 8px;
      color: var(--muted);
    }
    .split .hunk-text {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .side {
      min-width: 0;
      overflow-x: auto;
    }
    .side.right {
      border-left: 1px solid var(--line);
    }
    .rows {
      width: max-content;
      min-width: 100%;
    }
    .half {
      display: flex;
      height: 18px;
      white-space: pre;
    }
    .half.added {
      background: var(--add);
    }
    .half.removed {
      background: var(--del);
    }
    .half.filler {
      background: var(--panel2);
    }
    .half.sel {
      background: var(--sel);
    }
    .split .num {
      width: 40px;
    }
    .split[data-select='removed'] .half.right .code,
    .split[data-select='added'] .half.left .code {
      user-select: none;
    }
    /* Word highlights (spec §15): background only, so syntax colours stay. */
    .added:not(.sel) .word-hl {
      background: var(--add-word);
    }
    .removed:not(.sel) .word-hl {
      background: var(--del-word);
    }
    .t-keyword {
      color: var(--accent);
      font-weight: 600;
    }
    .t-string {
      color: var(--add-text);
    }
    .t-number {
      color: var(--warn);
    }
    .t-comment {
      color: var(--muted);
      font-style: italic;
    }
  `,
})
export class FileDiffCard {
  readonly file = input.required<FileDiff>();
  /** Set in the changes pane: the zone the card sits in. */
  readonly zone = input<Zone | null>(null);
  readonly untracked = input(false);
  /** Conflict cards have no zone, so file/hunk/line staging stays off. */
  readonly conflicts = input<number | null>(null);
  readonly openFile = output<void>();
  readonly markResolved = output<void>();
  /** Picked by a header click (spec §16.3). */
  readonly selected = input(false);
  /** The gutter's picked lines in this file, as `lineKey` values. */
  readonly pickedLines = input<ReadonlySet<string> | null>(null);
  readonly focusedHunk = input<number | null>(null);
  readonly hunkFocus = output<number>();
  readonly fileAction = output<void>();
  readonly hunkAction = output<number>();
  /** Discard file, confirmed (Unstaged only). */
  readonly fileDiscard = output<void>();
  /** Discard hunk / lines, confirmed (Unstaged only). */
  readonly hunkDiscard = output<number>();
  readonly headerClick = output<MouseEvent>();
  /** Right-click on the header: the file's context menu (spec §6.2 `file`). */
  readonly headerMenu = output<MouseEvent>();
  protected readonly claimMenu = claimMenu;
  /** `side` is the split gutter pressed, `null` in the unified view. */
  readonly linePress = output<{ at: LinePoint; shift: boolean; side: LineSide | null }>();
  readonly lineDrag = output<LinePoint>();

  private readonly collapse = inject(DiffCollapse);
  private readonly layout = inject(LayoutStore);
  private readonly pane = inject(DiffPane);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    // Both split strips take the wider one's width, so they scroll sideways
    // in step to the end.
    afterRenderEffect(() => {
      if (!this.split() || this.wrap()) return;
      this.hunks();
      const strips = [...this.host.querySelectorAll<HTMLElement>('.sides .rows')];
      for (const strip of strips) strip.style.minWidth = '';
      const width = Math.max(...strips.map((strip) => strip.scrollWidth));
      for (const strip of strips) strip.style.minWidth = `max(100%, ${width}px)`;
    });
  }

  protected readonly SIGN = SIGN;
  protected readonly SIDES = SIDES;
  protected readonly rowLine = rowLine;
  /** The column the last text selection started in (see `startSelect`). */
  private selectSide: LineSide = 'removed';
  protected readonly wrap = computed(() => this.layout.layout().wrapLines);
  protected readonly split = computed(
    () =>
      this.pane.view() === 'split' &&
      this.conflicts() === null &&
      showsSplit(this.file(), this.untracked()),
  );
  protected readonly binaryLabel = binaryLabel;
  protected readonly collapsed = computed(
    () => !this.file().binary && this.collapse.isCollapsed(this.file()),
  );
  /** Tokens and word highlights only for an open diff: a collapsed one gets neither. */
  protected readonly hunks = computed(() => {
    if (this.collapsed()) return [];
    const { path, hunks, status } = this.file();
    const whole: WholeFile =
      this.untracked() || status === 'A' ? 'added' : status === 'D' ? 'deleted' : null;
    let top = 0;
    return hunks.map((hunk) => {
      const pairs = this.split() ? splitRows(hunk.lines) : [];
      const headTop = top;
      top += HEAD_HEIGHT + pairs.length * ROW_HEIGHT;
      const conflicted = this.conflicts() !== null;
      const tints = conflicted ? conflictTints(hunk.lines) : [];
      // Conflict diffs get no word highlights (spec §15).
      const words = conflicted ? [] : lineHighlights(hunk.lines);
      return {
        header: hunk.header,
        heading: hunkHeading(hunk, whole),
        rows: hunk.lines.map((line, index): Row => ({
          line,
          tokens: markWords(highlight(line.text, path), words[index] ?? null),
          tint: tints[index] ?? '',
        })),
        pairs,
        /** In split, where the header sits over both columns. */
        top: headTop,
      };
    });
  });
  /**
   * The card's height in px before it is first drawn. Off-screen cards skip
   * layout and paint (`content-visibility: auto`), so resizing a pane costs
   * the cards in view only (#129); until drawn once, a card takes this
   * height (`contain-intrinsic-block-size`), and after, the height it last had.
   */
  protected readonly estimate = computed(() => {
    const hunks = this.hunks();
    if (!hunks.length) return FILE_HEAD_HEIGHT + BODY_NOTE_HEIGHT;
    const split = this.split();
    const head = split ? HEAD_HEIGHT : UNIFIED_HEAD_HEIGHT;
    const rows = hunks.reduce((sum, hunk) => sum + (split ? hunk.pairs : hunk.rows).length, 0);
    return FILE_HEAD_HEIGHT + hunks.length * head + rows * ROW_HEIGHT;
  });
  protected readonly statusName = computed(
    () =>
      ({ A: 'Added', M: 'Modified', D: 'Deleted', R: 'Renamed', C: 'Copied', T: 'Type changed' })[
        this.file().status
      ],
  );

  /** A hunk's row by line index, typed for the untyped `#half` template context. */
  protected rowAt(rows: readonly Row[], index: number | null): Row | null {
    return index === null ? null : rows[index];
  }

  protected isPicked(hunk: number, line: number): boolean {
    return this.pickedLines()?.has(lineKey({ hunk, line })) ?? false;
  }

  /** "Stage hunk", or "Stage lines" when the gutter picked lines in it. */
  protected hunkLabel(zone: Zone, hunk: number): string {
    return `${zone === 'unstaged' ? 'Stage' : 'Unstage'} ${this.hunkWhat(hunk)}`;
  }

  /** "lines" when the gutter picked lines in this hunk, else "hunk". */
  protected hunkWhat(hunk: number): 'lines' | 'hunk' {
    const lines = [...(this.pickedLines() ?? [])].some((key) => key.startsWith(`${hunk}:`));
    return lines ? 'lines' : 'hunk';
  }

  /** Scrolling one split column sideways scrolls the other with it. */
  protected syncScroll(event: Event): void {
    const side = event.target as HTMLElement;
    const other = side.parentElement?.querySelector<HTMLElement>(
      side.classList.contains('left') ? '.side.right' : '.side.left',
    );
    if (other && other.scrollLeft !== side.scrollLeft) other.scrollLeft = side.scrollLeft;
  }

  /**
   * A press in a split code column: the other column turns unselectable, so
   * a text selection stays in this one. Set on the element right away, not
   * through a binding, so it already applies to the selection this press
   * starts.
   */
  protected startSelect(event: PointerEvent, side: LineSide): void {
    const diff = (event.currentTarget as HTMLElement).closest('.diff');
    // A selection still held in the other column would turn this press into
    // a drag of that selection: drop it first.
    if (diff?.getAttribute('data-select') !== side) document.getSelection()?.removeAllRanges();
    this.selectSide = side;
    diff?.setAttribute('data-select', side);
  }

  /** In split, copies the selected text of one column, a line per row (spec §15). */
  protected copy(event: ClipboardEvent): void {
    const selection = document.getSelection();
    if (!this.split() || !selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const column = this.selectSide === 'removed' ? 'left' : 'right';
    const host = event.currentTarget as HTMLElement;
    const lines = [...host.querySelectorAll(`.half.${column}:not(.filler) .code`)]
      .filter((code) => range.intersectsNode(code))
      .map((code) => {
        const part = document.createRange();
        part.selectNodeContents(code);
        if (code.contains(range.startContainer)) {
          part.setStart(range.startContainer, range.startOffset);
        }
        if (code.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
        return part.toString();
      });
    if (!lines.length || !event.clipboardData) return;
    event.clipboardData.setData('text/plain', lines.join('\n'));
    event.preventDefault();
  }

  protected press(event: PointerEvent, hunk: number, line: number, side: LineSide | null): void {
    if (!this.zone() || event.button !== 0) return;
    // Keep the drag from selecting text.
    event.preventDefault();
    this.linePress.emit({ at: { hunk, line }, shift: event.shiftKey, side });
  }

  protected toggle(): void {
    this.collapse.setCollapsed(this.file().path, !this.collapsed());
  }
}
