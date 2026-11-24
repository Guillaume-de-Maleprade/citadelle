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
});
