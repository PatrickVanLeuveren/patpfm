// Business dates are plain 'YYYY-MM-DD' strings; arithmetic is done in UTC.
export type Day = string;

export const toDate = (d: Day) => new Date(d + 'T00:00:00Z');
export const toDay = (d: Date): Day => d.toISOString().slice(0, 10);
export const today = (): Day => toDay(new Date());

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
