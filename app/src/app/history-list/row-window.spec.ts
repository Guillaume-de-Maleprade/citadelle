import { rowWindow } from './row-window';

describe('history row window', () => {
  // 44px rows, the first one 100px down the scrolling content.
  const at = (scrollTop: number, viewport = 440, count = 1000) =>
    rowWindow({ scrollTop, viewport, listTop: 100, rowHeight: 44, count, overscan: 20 });

  it('renders the rows in view plus the overscan below at the top of the list', () => {
    // 440px from 0 shows content 0–440: rows 0 to 7 (row 7 spans 408–452).
    expect(at(0)).toEqual({ start: 0, end: 28 });
  });

  it('renders the overscan above and below once scrolled', () => {
    // Content 4500–4940: rows (4500 − 100) / 44 = 100 to 109.
    expect(at(4500)).toEqual({ start: 80, end: 130 });
  });

  it('stops at the end of the list', () => {
    expect(at(43_700)).toEqual({ start: 970, end: 1000 });
  });

  it('keeps one window of rows past the end when the list shrank under the scroll', () => {
    expect(at(43_700, 440, 50)).toEqual({ start: 30, end: 50 });
  });

  it('renders only the overscan while the view has no height yet', () => {
    expect(at(0, 0)).toEqual({ start: 0, end: 20 });
  });

  describe('while scrolling', () => {
    const from = (scrollTop: number, current: { start: number; end: number }) =>
      rowWindow({
        scrollTop,
        viewport: 440,
        listTop: 100,
        rowHeight: 44,
        count: 1000,
        overscan: 20,
        current,
      });

    it('keeps the rendered rows while at least half the overscan stays on each side', () => {
      // Rows 110 to 119 in view; rendered 80 to 130 leaves 11 below.
      expect(from(4500 + 440, { start: 80, end: 130 })).toEqual({ start: 80, end: 130 });
    });

    it('moves the window once fewer than half the overscan rows are left', () => {
      // Rows 112 to 121 in view: only 9 left below 130.
      expect(from(4500 + 528, { start: 80, end: 130 })).toEqual({ start: 92, end: 142 });
    });
  });

  it('renders nothing for an empty list', () => {
    expect(at(0, 440, 0)).toEqual({ start: 0, end: 0 });
  });
});
