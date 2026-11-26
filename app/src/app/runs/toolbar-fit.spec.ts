import { fitCount } from './toolbar-fit';

describe('fitCount', () => {
  it('shows every action when they all fit, with no ⋯ button', () => {
    // 60 + 4 + 60 + 4 + 60 = 188
    expect(fitCount([60, 60, 60], 188, 4, 28)).toBe(3);
  });

  it('keeps room for the ⋯ button once one action overflows', () => {
    // Two actions and ⋯: 60 + 4 + 60 + 4 + 28 = 156.
    expect(fitCount([60, 60, 60], 187, 4, 28)).toBe(2);
    expect(fitCount([60, 60, 60], 156, 4, 28)).toBe(2);
    expect(fitCount([60, 60, 60], 155, 4, 28)).toBe(1);
  });

  it('keeps place order: a narrow later action does not jump ahead of a wide one', () => {
    expect(fitCount([60, 200, 20], 130, 4, 28)).toBe(1);
  });

  it('shows only ⋯ when not even the first action fits', () => {
    expect(fitCount([60, 60], 40, 4, 28)).toBe(0);
  });

  it('shows nothing to fit with no actions', () => {
    expect(fitCount([], 0, 4, 28)).toBe(0);
  });
});
