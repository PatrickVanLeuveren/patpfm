/**
 * Checks and formats for plain values, used all over the backend. It imports nothing but a type,
 * so every module can use it.
 */
import type { Day } from './dates.js';

/** An id as the database makes them. Only the form is checked: whether it exists is the query's business. */
export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

/** A day, `YYYY-MM-DD`, that is on the calendar: not 30 February. */
export const isDay = (v: unknown): v is Day =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) &&
  new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
const eur0 = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
/** Cents as euros, with the cents: €1,234.50. */
export const money = (cents: number) => eur.format(cents / 100);
/** Cents as whole euros, rounded: €1,235. */
export const money0 = (cents: number) => eur0.format(Math.round(cents / 100));
