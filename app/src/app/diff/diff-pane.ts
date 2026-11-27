import {
  DestroyRef,
  Directive,
  ElementRef,
  Injectable,
  computed,
  inject,
  signal,
} from '@angular/core';

import { DiffView } from '../commands/commands';
import { LayoutStore } from '../layout-store';

/** A split column needs room for this many characters of code (spec §15). */
const MIN_SPLIT_CHARS = 50;
/** A split column's gutter in px: line number (`.split .num`) and sign (`.sign`). */
const SPLIT_GUTTER = 40 + 16;
/** The right column's border (`.side.right`, `.pair > .half.right`). */
const COLUMN_BORDER = 1;
/** A file card's left and right borders (`app-file-diff`). */
const CARD_BORDER = 2;

/**
 * Whether a card `width` px wide inside its border leaves both split columns
 * at least 50 characters of code, gutter excluded (the right column, with its
 * border, is the narrower one).
 */
export function fitsSplit(width: number, charWidth: number): boolean {
  return width / 2 - COLUMN_BORDER - SPLIT_GUTTER >= MIN_SPLIT_CHARS * charWidth;
}

/** A monospace character's width in px when it cannot be measured (12px font). */
const FALLBACK_CHAR_WIDTH = 7.2;

/**
 * One pane's diffs (spec §15): the Changes pane or the commit details.
 * Falls back to unified while any of its cards is too narrow for split, so
 * all the pane's cards switch together; the saved Diff view never changes.
 * Provided by each pane component. Cards fill the width of the column they
 * sit in, so it measures each column (`DiffColumn`), not each card: a
 * resize costs one check per column, whatever the number of cards (#129).
 */
@Injectable()
export class DiffPane {
  private readonly layout = inject(LayoutStore);
  private readonly fits = signal(new Map<object, boolean>());

  /** The saved view is split but a card is too narrow for it. */
  readonly narrow = computed(
    () => this.layout.layout().diffView === 'split' && [...this.fits().values()].includes(false),
  );
  /** The view the pane's cards show. */
  readonly view = computed<DiffView>(() =>
    this.narrow() ? 'unified' : this.layout.layout().diffView,
  );

  /** A column's card width inside the card border, and its monospace character width. */
  report(column: object, width: number, charWidth: number): void {
    const fits = fitsSplit(width, charWidth);
    if (this.fits().get(column) === fits) return;
    this.fits.update((all) => new Map(all).set(column, fits));
  }

  forget(column: object): void {
    this.fits.update((all) => {
      const next = new Map(all);
      next.delete(column);
      return next;
    });
  }

  /**
   * Reports the width of the cards in the column `element` live until
   * `destroyRef` fires: its width inside its padding, less a card's border.
   * A resize observer reports at most once per frame, during a divider drag
   * too (spec §15: measured live). The diff font is measured once the
   * element is in the page (before, `--mono` is unset), and again once web
   * fonts load.
   */
  observe(element: HTMLElement, destroyRef: DestroyRef): void {
    if (typeof ResizeObserver === 'undefined') return;
    let charWidth: number | null = null;
    let destroyed = false;
    const report = () => {
      if (destroyed || !element.isConnected) return;
      charWidth ??= measureCharWidth(element);
      this.report(element, cardWidth(element), charWidth);
    };
    const observer = new ResizeObserver(report);
    observer.observe(element);
    document.fonts?.ready.then(() => {
      charWidth = null;
      report();
    });
    destroyRef.onDestroy(() => {
      destroyed = true;
      observer.disconnect();
      this.forget(element);
    });
  }
}

/** A card's width inside its border, in the column `element`. */
function cardWidth(element: HTMLElement): number {
  const style = getComputedStyle(element);
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  return element.clientWidth - padding - CARD_BORDER;
}

/**
 * Marks the element the file cards of a `DiffPane` sit in, a column at
 * their full width: the pane measures it to pick split or unified.
 */
@Directive({ selector: '[appDiffColumn]' })
export class DiffColumn {
  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    inject(DiffPane).observe(element, inject(DestroyRef));
  }
}

/** The diff font's character width, read from `--mono` at 12px (`.diff`). */
function measureCharWidth(element: HTMLElement): number {
  const context = document.createElement('canvas').getContext?.('2d');
  if (!context) return FALLBACK_CHAR_WIDTH;
  context.font = `12px ${getComputedStyle(element).getPropertyValue('--mono') || 'monospace'}`;
  return context.measureText('0').width || FALLBACK_CHAR_WIDTH;
}
