import { DateStyle, dateStyle, fullDate, rowDate } from './row-date';

/** Seconds since the epoch of a local date and time. */
const at = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  new Date(year, month - 1, day, hour, minute).getTime() / 1000;

/** Intl may put a narrow no-break space before AM/PM. */
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('history row date', () => {
  // Friday 20 March 2026, 18:00.
  const now = at(2026, 3, 20, 18);
  const gb24: DateStyle = { locale: 'en-GB', hour12: false };
  const us12: DateStyle = { locale: 'en-US', hour12: true };

  it('shows only the time for today', () => {
    expect(rowDate(at(2026, 3, 20, 9, 5), now, gb24)).toBe('9:05');
    expect(rowDate(at(2026, 3, 20, 0, 0), now, gb24)).toBe('0:00');
    expect(plain(rowDate(at(2026, 3, 20, 21, 55), now, us12))).toBe('9:55 PM');
  });

  it('shows the weekday and time for the six days before today', () => {
    expect(rowDate(at(2026, 3, 18, 22, 22), now, gb24)).toBe('Wed, 22:22');
    expect(plain(rowDate(at(2026, 3, 14, 7, 30), now, us12))).toBe('Sat, 7:30 AM');
  });

  it('shows the day and month from a week ago, in the locale order', () => {
    expect(rowDate(at(2026, 3, 13, 23, 59), now, gb24)).toBe('13 Mar');
    expect(rowDate(at(2026, 3, 12, 12), now, us12)).toBe('Mar 12');
  });

  it('adds the year for another year', () => {
    expect(rowDate(at(2025, 12, 31, 12), now, gb24)).toBe('31 Dec 2025');
    expect(rowDate(at(2025, 12, 31, 12), now, us12)).toBe('Dec 31, 2025');
  });

  it('shows a commit dated after today as a date, not a time', () => {
    expect(rowDate(at(2026, 3, 21, 9), now, gb24)).toBe('21 Mar');
  });

  it('gives the absolute date and time for the tooltip', () => {
    expect(fullDate(at(2025, 12, 31, 21, 5), gb24)).toBe('Wed, 31 Dec 2025, 21:05');
    expect(plain(fullDate(at(2025, 12, 31, 21, 5), us12))).toBe('Wed, Dec 31, 2025, 9:05 PM');
  });
});

describe('date style', () => {
  const os = { locale: 'fr-FR', hour12: true };

  it('follows the OS clock and locale on system', () => {
    expect(dateStyle('system', os)).toEqual({ locale: 'fr-FR', hour12: true });
  });

  it('forces the clock on 24h and 12h, keeping the OS locale', () => {
    expect(dateStyle('24h', os)).toEqual({ locale: 'fr-FR', hour12: false });
    expect(dateStyle('12h', { locale: null, hour12: false })).toEqual({
      locale: undefined,
      hour12: true,
    });
  });

  it("leaves the WebView's defaults when the OS gives nothing", () => {
    expect(dateStyle('system', { locale: null, hour12: null })).toEqual({
      locale: undefined,
      hour12: undefined,
    });
  });
});
