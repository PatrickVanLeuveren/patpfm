/**
 * Checks and formats for plain values, used all over the backend. It imports nothing but a type
 * and the running language, so every module can use it.
 */
import type { Day } from './dates.js';
import { language } from './language.js';

/** An id as the database makes them. Only the form is checked: whether it exists is the query's business. */
export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

/** A day, `YYYY-MM-DD`, that is on the calendar: not 30 February. */
export const isDay = (v: unknown): v is Day =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) &&
  new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

const FORMATS = {
  en: 'en-IE',
  nl: 'nl-NL',
} as const;
const format = (lang: keyof typeof FORMATS, digits?: 0) =>
  new Intl.NumberFormat(FORMATS[lang], { style: 'currency', currency: 'EUR', maximumFractionDigits: digits });
const eur = { en: format('en'), nl: format('nl') };
const eur0 = { en: format('en', 0), nl: format('nl', 0) };
/** Cents as euros, with the cents: €1,234.50, or € 1.234,50 for a Dutch reader. */
export const money = (cents: number) => eur[language()].format(cents / 100);
/** Cents as whole euros, rounded: €1,235. */
export const money0 = (cents: number) => eur0[language()].format(Math.round(cents / 100));
