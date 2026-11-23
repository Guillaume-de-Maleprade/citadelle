import { shownChips } from './chip-fold';

describe('chip folding', () => {
  // Line 2 holds the author, then the chips, GAP apart; the pill is 40 wide.
  const fold = (line: number, chips: number[]) =>
    shownChips({ line, author: 100, chips, pill: 40, gap: 4 });

  it('shows every chip that fits', () => {
    expect(fold(500, [60, 60, 60])).toBe(3);
    // 100 + 3 × (4 + 60) = 292: exactly enough.
    expect(fold(292, [60, 60, 60])).toBe(3);
  });

  it('folds from the last chip, keeping room for the pill', () => {
    // Two chips and the pill: 100 + 2 × 64 + 44 = 272.
    expect(fold(291, [60, 60, 60])).toBe(2);
    expect(fold(272, [60, 60, 60])).toBe(2);
    expect(fold(271, [60, 60, 60])).toBe(1);
  });

  it('folds every chip before the author gives up any room', () => {
    expect(fold(150, [60, 60])).toBe(0);
    expect(fold(20, [60, 60])).toBe(0);
  });

  it('has nothing to fold on a row without chips', () => {
    expect(fold(20, [])).toBe(0);
  });
});
