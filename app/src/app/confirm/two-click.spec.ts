import { ARMED_MS, TwoClick } from './two-click';

describe('TwoClick', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('arms on the first click and confirms on the second', () => {
    const confirm = new TwoClick();

    expect(confirm.click()).toBe(false);
    expect(confirm.armed()).toBe(true);
    expect(confirm.click()).toBe(true);
    expect(confirm.armed()).toBe(false);
  });

  it('reverts after 3 s, so a late second click only arms again', () => {
    const confirm = new TwoClick();
    confirm.click();

    vi.advanceTimersByTime(ARMED_MS - 1);
    expect(confirm.armed()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(confirm.armed()).toBe(false);
    expect(confirm.click()).toBe(false);
  });

  it('disarming (pointer leaves, Esc) needs two fresh clicks', () => {
    const confirm = new TwoClick();
    confirm.click();

    confirm.disarm();

    expect(confirm.armed()).toBe(false);
    expect(confirm.click()).toBe(false);
    expect(confirm.click()).toBe(true);
  });

  it('a timer from an earlier arming does not cut a later one short', () => {
    const confirm = new TwoClick();
    confirm.click();
    vi.advanceTimersByTime(2000);
    confirm.disarm();
    confirm.click();

    vi.advanceTimersByTime(2000);

    expect(confirm.armed()).toBe(true);
  });
});
