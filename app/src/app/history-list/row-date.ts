import { DateLocale, TimeFormat } from '../commands/commands';

/** The locale and clock history dates use; `undefined` leaves the WebView's default. */
export interface DateStyle {
  locale: string | undefined;
  hour12: boolean | undefined;
}

/** `[settings] time_format` over the OS regional format (spec §27). */
export function dateStyle(format: TimeFormat, os: DateLocale): DateStyle {
  const forced = { '24h': false, '12h': true, system: os.hour12 ?? undefined }[format];
  return { locale: os.locale ?? undefined, hour12: forced };
}

/**
 * A history row's date (spec §14): the time today, the weekday and time in
 * the six days before, then the day and month, with the year when it isn't
 * this year.
 */
export function rowDate(seconds: number, nowSeconds: number, style: DateStyle): string {
  const date = new Date(seconds * 1000);
  const now = new Date(nowSeconds * 1000);
  // Calendar days, not 24-hour steps, so a DST change moves no boundary.
  const day = (offset: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const startOfToday = day(0);
  const startOfWeek = day(-6);
  const startOfTomorrow = day(1);
  const time = date.toLocaleTimeString(style.locale, {
    hour: 'numeric',
    minute: '2-digit',
    hour12: style.hour12,
  });
  if (date >= startOfToday && date < startOfTomorrow) return time;
  if (date >= startOfWeek && date < startOfToday) {
    return `${date.toLocaleDateString(style.locale, { weekday: 'short' })}, ${time}`;
  }
  return date.toLocaleDateString(style.locale, {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/** The absolute date and time, for a row date's tooltip. */
export function fullDate(seconds: number, style: DateStyle): string {
  return new Date(seconds * 1000).toLocaleString(style.locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: style.hour12,
  });
}
