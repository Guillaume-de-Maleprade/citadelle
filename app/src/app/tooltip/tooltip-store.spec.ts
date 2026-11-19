import { TestBed } from '@angular/core/testing';

import { TOOLTIP_DELAY_MS, TooltipStore } from './tooltip-store';

describe('TooltipStore', () => {
  let store: TooltipStore;
  const anchor = document.createElement('button');

  beforeEach(() => {
    vi.useFakeTimers();
    store = TestBed.inject(TooltipStore);
  });
  afterEach(() => vi.useRealTimers());

  it('shows the text after a short hover', () => {
    store.hover(anchor, 'Fetch\nRuns: git fetch');
    expect(store.shown()).toBeNull();

    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(store.shown()?.lines).toEqual(['Fetch', 'Runs: git fetch']);
  });

  it('never shows when the pointer leaves first, and hides when it leaves after', () => {
    store.hover(anchor, 'Fetch');
    store.leave(anchor);
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(store.shown()).toBeNull();

    store.hover(anchor, 'Fetch');
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    store.leave(anchor);
    expect(store.shown()).toBeNull();
  });

  it('shows nothing for empty text', () => {
    store.hover(anchor, '');
    vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    expect(store.shown()).toBeNull();
  });
});
