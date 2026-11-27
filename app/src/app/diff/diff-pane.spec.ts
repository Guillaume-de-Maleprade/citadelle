import { DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { MockCommands, provideMockCommands } from '../commands/mock-commands';
import { LayoutStore } from '../layout-store';
import { DiffPane, fitsSplit } from './diff-pane';

describe('narrow pane fallback', () => {
  // A 7px character: 50 of them need 350px of code area in each column.
  // A card 814px wide inside its border gives 407px a column, the right one
  // losing 1px to its border and 56px to its gutter: 350px left for code.
  it('keeps split when each column fits 50 characters of code', () => {
    expect(fitsSplit(814, 7)).toBe(true);
  });

  it('falls back to unified just under 50 characters', () => {
    expect(fitsSplit(813, 7)).toBe(false);
  });

  describe('in a pane', () => {
    let mock: MockCommands;
    let layout: LayoutStore;
    let pane: DiffPane;
    const wide = {};
    const narrow = {};

    beforeEach(() => {
      mock = new MockCommands();
      TestBed.configureTestingModule({ providers: [provideMockCommands(mock), DiffPane] });
      layout = TestBed.inject(LayoutStore);
      pane = TestBed.inject(DiffPane);
    });

    it('shows split while every card is wide enough', () => {
      pane.report(wide, 900, 7);

      expect(pane.narrow()).toBe(false);
      expect(pane.view()).toBe('split');
    });

    it('switches every card to unified when one is too narrow, keeping the saved split', () => {
      pane.report(wide, 900, 7);
      pane.report(narrow, 813, 7);

      expect(pane.narrow()).toBe(true);
      expect(pane.view()).toBe('unified');
      expect(layout.layout().diffView).toBe('split');
      expect(mock.calls).toEqual([]);
    });

    it('returns to split when the pane widens', () => {
      pane.report(narrow, 600, 7);
      pane.report(narrow, 814, 7);

      expect(pane.view()).toBe('split');
    });

    it('stops counting a card once it leaves', () => {
      pane.report(wide, 900, 7);
      pane.report(narrow, 600, 7);
      pane.forget(narrow);

      expect(pane.view()).toBe('split');
    });

    it('is not narrow while the saved view is unified', () => {
      layout.toggleDiffView();
      pane.report(narrow, 600, 7);

      expect(pane.narrow()).toBe(false);
      expect(pane.view()).toBe('unified');
    });
  });
  describe('measuring a column of cards', () => {
    let pane: DiffPane;
    let resized: () => void;
    let fontsLoaded: () => void;
    /** The diff font's character width in px, by font-family. */
    let widths: Record<string, number>;

    beforeEach(() => {
      TestBed.configureTestingModule({
        providers: [provideMockCommands(new MockCommands()), DiffPane],
      });
      pane = TestBed.inject(DiffPane);
      widths = { monospace: 6, 'Real Mono': 7 };
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: () => void) {
            resized = callback;
          }
          observe(): void {}
          disconnect(): void {}
        },
      );
      const ready = new Promise<void>((resolve) => (fontsLoaded = resolve));
      Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } });
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        font: '',
        measureText(this: { font: string }) {
          const family = this.font.replace(/^12px /, '');
          return { width: widths[family] ?? 0 };
        },
      } as unknown as CanvasRenderingContext2D);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      delete (document as { fonts?: unknown }).fonts;
      document.documentElement.style.removeProperty('--mono');
    });

    /**
     * A column whose cards are 814px wide inside their 1px borders: split
     * fits 7px characters, not 8px ones.
     */
    function cardColumn(width = 816): HTMLElement {
      const element = document.createElement('div');
      Object.defineProperty(element, 'clientWidth', { value: width });
      return element;
    }

    const destroyRef = { onDestroy: () => () => {} } as unknown as DestroyRef;

    it('takes the column’s padding and a card’s border off its width', () => {
      document.documentElement.style.setProperty('--mono', 'Real Mono');
      const column = cardColumn(832);
      column.style.padding = '8px';
      document.body.append(column);
      pane.observe(column, destroyRef);
      resized();
      expect(pane.view()).toBe('split');

      column.style.padding = '9px';
      resized();
      expect(pane.view()).toBe('unified');
      column.remove();
    });

    it('measures the diff font once the card is in the page', () => {
      document.documentElement.style.setProperty('--mono', 'Real Mono');
      widths['monospace'] = 8;
      const element = cardColumn();
      pane.observe(element, destroyRef);
      document.body.append(element);
      resized();

      expect(pane.view()).toBe('split');
      element.remove();
    });

    it('measures again once web fonts load', async () => {
      document.documentElement.style.setProperty('--mono', 'Real Mono');
      const element = cardColumn();
      document.body.append(element);
      pane.observe(element, destroyRef);
      resized();
      expect(pane.view()).toBe('split');

      widths['Real Mono'] = 8;
      fontsLoaded();
      await Promise.resolve();
      await Promise.resolve();

      expect(pane.view()).toBe('unified');
      element.remove();
    });
  });
});
