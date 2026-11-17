import { relativeTime } from './relative-time';

describe('relativeTime', () => {
  const now = 1_700_000_000;
  const ago = (seconds: number) => relativeTime(now - seconds, now);

  it('reads like a person would say it', () => {
    expect(ago(30)).toBe('just now');
    expect(ago(5 * 60)).toBe('5 min ago');
    expect(ago(3 * 3600)).toBe('3 h ago');
    expect(ago(30 * 3600)).toBe('yesterday');
    expect(ago(4 * 86400)).toBe('4 days ago');
  });

  it('falls back to the date after a month', () => {
    expect(relativeTime(0, now)).toContain('1970');
  });
});
