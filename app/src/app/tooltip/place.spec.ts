import { placeBelow } from './place';

const VIEW = { width: 1000, height: 800 };

describe('placeBelow', () => {
  it('opens under the anchor, aligned to its left edge', () => {
    const anchor = { left: 100, top: 50, right: 140, bottom: 80 };
    expect(placeBelow(anchor, { width: 200, height: 100 }, VIEW)).toEqual({ x: 100, y: 86 });
  });

  it('moves left to stay inside the window', () => {
    const anchor = { left: 900, top: 50, right: 940, bottom: 80 };
    expect(placeBelow(anchor, { width: 300, height: 100 }, VIEW).x).toBe(692);
  });

  it('flips above the anchor when there is no room below', () => {
    const anchor = { left: 100, top: 700, right: 140, bottom: 730 };
    expect(placeBelow(anchor, { width: 200, height: 150 }, VIEW).y).toBe(544);
  });

  it('keeps the window edge gap when it fits neither below nor above', () => {
    const anchor = { left: 100, top: 300, right: 140, bottom: 330 };
    expect(placeBelow(anchor, { width: 200, height: 790 }, VIEW).y).toBe(8);
  });
});
