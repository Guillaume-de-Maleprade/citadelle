import { moveActive } from './switcher-list';

describe('moveActive', () => {
  it('moves down and up, wrapping at both ends', () => {
    expect(moveActive(0, 1, 3)).toBe(1);
    expect(moveActive(2, 1, 3)).toBe(0);
    expect(moveActive(0, -1, 3)).toBe(2);
  });

  it('stays on 0 in an empty list', () => {
    expect(moveActive(0, 1, 0)).toBe(0);
  });
});
