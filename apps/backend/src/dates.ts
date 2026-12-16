import { config } from './config.js';
import { t } from './i18n.js';

// Business dates are plain 'YYYY-MM-DD' strings; arithmetic is done in UTC.
export type Day = string;

/** The date as a Date at midnight UTC, for date arithmetic. */
export const toDate = (d: Day) => new Date(d + 'T00:00:00Z');

/** Why a date is not a banking day, in words in the running language. */
export const whyNoBanking = (d: Day) => {
  const w = toDate(d).getUTCDay();
  return w === 6 ? t('a Saturday') : w === 0 ? t('a Sunday') : t('a bank holiday');
};
/** Back from date arithmetic: a Date made by `toDate` (midnight UTC) to its day. Not for a moment in time: use `dayIn`. */
export const toDay = (d: Date): Day => d.toISOString().slice(0, 10);

const formats = new Map<string, Intl.DateTimeFormat>();
/**
 * The calendar day of a moment in time in a time zone, by default the app's (Dutch time). At 00:30
 * in Amsterdam it is already the next day there, while UTC still says the day before.
 */
export function dayIn(moment: Date, timeZone = config.timeZone): Day {
  let f = formats.get(timeZone);
  if (!f)
    formats.set(
      timeZone,
      (f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })),
    );
  const part = (type: string) => f.formatToParts(moment).find((p) => p.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
/** Today in the app's time zone. */
export const today = (): Day => dayIn(new Date());

export function addDays(d: Day, n: number): Day {
  const x = toDate(d);
  x.setUTCDate(x.getUTCDate() + n);
  return toDay(x);
}

/** Adds calendar months, clamping the day to the length of the target month. */
export function addMonths(d: Day, n: number, dayOfMonth?: number): Day {
  const x = toDate(d);
  const dom = dayOfMonth ?? x.getUTCDate();
  const first = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(dom, last));
  return toDay(first);
}

export const diffDays = (a: Day, b: Day) => Math.round((toDate(a).getTime() - toDate(b).getTime()) / 86400000);
export const monthStart = (d: Day): Day => d.slice(0, 8) + '01';
export const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

// ───────────── Banking days (TARGET2: the days euro payments are not processed) ─────────────

/** Easter Sunday (Gregorian), by the anonymous algorithm. */
export function easter(year: number): Day {
  const a = year % 19,
    b = Math.floor(year / 100),
    c = year % 100,
    d = Math.floor(b / 4),
    e = b % 4,
    f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31),
    day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
const holidayCache = new Map<number, Set<Day>>();
export function bankHolidays(year: number): Set<Day> {
  let s = holidayCache.get(year);
  if (!s) {
    const e = easter(year);
    s = new Set([`${year}-01-01`, addDays(e, -2), addDays(e, 1), `${year}-05-01`, `${year}-12-25`, `${year}-12-26`]);
    holidayCache.set(year, s);
  }
  return s;
}
export const isBankingDay = (d: Day) => {
  const w = toDate(d).getUTCDay();
  return w !== 0 && w !== 6 && !bankHolidays(Number(d.slice(0, 4))).has(d);
};
/** The banking day on or before a date: when a salary is paid if its day is not a banking day. */
export const previousBankingDay = (d: Day): Day => {
  let x = d;
  while (!isBankingDay(x)) x = addDays(x, -1);
  return x;
};
/** The banking day on or after a date: when a collection happens if its day is not a banking day. */
export const nextBankingDay = (d: Day): Day => {
  let x = d;
  while (!isBankingDay(x)) x = addDays(x, 1);
  return x;
};
