import { language, locale, t } from './i18n';

export class Unauthorized extends Error {}

export async function api<T = any>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(`/api${path}`, {
    method: init?.method ?? 'GET',
    // The language of the page: for what the server says before it knows who is signed in.
    headers: { 'accept-language': language, ...(init?.body ? { 'content-type': 'application/json' } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    credentials: 'same-origin',
  });
  if (r.status === 401 && path !== '/login') throw new Unauthorized();
  const data = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Object.assign(new Error(data.error ?? t('Request failed ({status})', { status: r.status })), {
      field: data.field as string | undefined,
      status: r.status,
    });
  return data as T;
}

/** Amounts as an English or a Dutch reader writes them: €1,234.50 or € 1.234,50. */
const numbers = language === 'nl' ? 'nl-NL' : 'en-IE';
const eur = new Intl.NumberFormat(numbers, { style: 'currency', currency: 'EUR' });
const eur0 = new Intl.NumberFormat(numbers, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const money = (cents: number) => eur.format(cents / 100);
export const money0 = (cents: number) => eur0.format(cents / 100);
const d = (s: string) => new Date(s + 'T00:00:00Z');
export const day = (s: string) => d(s).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const dayLong = (s: string) =>
  d(s).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const month = (s: string) => d(s).toLocaleDateString(locale, { month: 'short', timeZone: 'UTC' });
export const monthYear = (s: string) =>
  d(s).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** A Date made from a day string (midnight UTC) back to its day. Not for "now": use `todayIs`. */
export const iso = (x: Date) => x.toISOString().slice(0, 10);

/** The app's time zone (Dutch time); the server says which in /api/me. */
let timeZone = 'Europe/Amsterdam';
export const setTimeZone = (zone?: string) => {
  if (zone) timeZone = zone;
};
/** The calendar day of a moment in the app's time zone, whatever zone the device is set to. */
export function dayOf(moment: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(moment);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
/** Today in the app's time zone: at 00:30 in Amsterdam it is the new day, although UTC still says the day before. */
export const todayIs = () => dayOf(new Date());
/** A day plus or minus a number of days, or of months (the end of a shorter month when the day does not exist). */
export const addDaysTo = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return iso(x);
};
export const addMonthsTo = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`),
    day = x.getUTCDate();
  x.setUTCDate(1);
  x.setUTCMonth(x.getUTCMonth() + n);
  x.setUTCDate(Math.min(day, new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate()));
  return iso(x);
};
export function change(now: number, before: number): { text: string; up: boolean } | null {
  if (!before) return null;
  const p = Math.round(((now - before) / before) * 100);
  return { text: `${p > 0 ? '+' : ''}${p}%`, up: p > 0 };
}

/**
 * The categories to pick for a transaction: the ones without subcategories, plus the one it has now
 * when that is a parent (such as Housing, above Rent and Mortgage), so the list can show it and the
 * row is not moved to another category without the user choosing one.
 */
export const categoryChoices = <T extends { id: string; parentId?: string | null }>(
  cats: T[] | undefined,
  current?: string | null,
) => (cats ?? []).filter((c) => c.id === current || !cats!.some((x) => x.parentId === c.id));
