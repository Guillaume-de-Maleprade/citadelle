import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

import { DiffView } from '../commands/commands';
import { LayoutStore } from '../layout-store';

/** A split column needs room for this many characters of code (spec §15). */
const MIN_SPLIT_CHARS = 50;
/** A split column's gutter in px: line number (`.split .num`) and sign (`.sign`). */
const SPLIT_GUTTER = 40 + 16;
/** The right column's border (`.side.right`, `.pair > .half.right`). */
const COLUMN_BORDER = 1;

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
 * Provided by each pane component.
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

  /** A card's width inside its border, and its monospace character width. */
  report(card: object, width: number, charWidth: number): void {
    const fits = fitsSplit(width, charWidth);
    if (this.fits().get(card) === fits) return;
    this.fits.update((all) => new Map(all).set(card, fits));
  }

  forget(card: object): void {
    this.fits.update((all) => {
      const next = new Map(all);
      next.delete(card);
      return next;
    });
  }

  /**
   * Reports `element`'s width live until `destroyRef` fires. The diff font is
   * measured once the element is in the page (before, `--mono` is unset), and
   * again once web fonts load.
   */
  observe(element: HTMLElement, destroyRef: DestroyRef): void {
    if (typeof ResizeObserver === 'undefined') return;
    let charWidth: number | null = null;
    let destroyed = false;
    const report = () => {
      if (destroyed || !element.isConnected) return;
      charWidth ??= measureCharWidth(element);
      this.report(element, element.clientWidth, charWidth);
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

/** The diff font's character width, read from `--mono` at 12px (`.diff`). */
function measureCharWidth(element: HTMLElement): number {
  const context = document.createElement('canvas').getContext?.('2d');
  if (!context) return FALLBACK_CHAR_WIDTH;
  context.font = `12px ${getComputedStyle(element).getPropertyValue('--mono') || 'monospace'}`;
  return context.measureText('0').width || FALLBACK_CHAR_WIDTH;
}
