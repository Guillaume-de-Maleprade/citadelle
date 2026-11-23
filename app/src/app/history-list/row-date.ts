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

/** The formats history dates use, each built once per style: building one is slow. */
const FORMATS = {
  time: { hour: 'numeric', minute: '2-digit' },
  weekday: { weekday: 'short' },
  dayMonth: { day: 'numeric', month: 'short' },
  dayMonthYear: { day: 'numeric', month: 'short', year: 'numeric' },
  full: {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  },
} satisfies Record<string, Intl.DateTimeFormatOptions>;

const formatters = new Map<string, Intl.DateTimeFormat>();

function format(date: Date, kind: keyof typeof FORMATS, style: DateStyle): string {
  const key = `${kind}|${style.locale}|${style.hour12}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    const clock = 'hour' in FORMATS[kind] ? { hour12: style.hour12 } : {};
    formatter = new Intl.DateTimeFormat(style.locale, { ...FORMATS[kind], ...clock });
    formatters.set(key, formatter);
  }
  return formatter.format(date);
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
  if (date >= startOfToday && date < startOfTomorrow) return format(date, 'time', style);
  if (date >= startOfWeek && date < startOfToday) {
    return `${format(date, 'weekday', style)}, ${format(date, 'time', style)}`;
  }
  return format(
    date,
    date.getFullYear() === now.getFullYear() ? 'dayMonth' : 'dayMonthYear',
    style,
  );
}

/** The absolute date and time, for a row date's tooltip. */
export function fullDate(seconds: number, style: DateStyle): string {
  return format(new Date(seconds * 1000), 'full', style);
}
