/**
 * The year ahead, month by month: what a usual month leaves over, and what the plans of the user's life
 * events change from their first day. A usual month is the regular income minus the fixed costs (each
 * as an amount per month) and the usual day-to-day spending for the days of that month. Transfers to
 * the user's own accounts are not counted: what is left over is what could be saved.
 */
import type { Client } from './db.js';
import { addMonths, diffDays, monthStart, type Day } from './dates.js';
import { PER_MONTH } from './finmonth.js';
import { dayToDayPerDay } from './forecast.js';
import { changesAhead } from './lifeevents.js';

/** Twelve months, this one first. */
export const YEAR_MONTHS = 12;

export interface PlanInMonth {
  eventId: string;
  icon: string;
  key: string;
  name: string;
  amount: number;
}
export interface MonthAhead {
  month: Day;
  income: number;
  fixedCosts: number;
  dayToDay: number;
  plans: PlanInMonth[];
  /** What is left over in a usual month, and with the plans. */
  usual: number;
  leftOver: number;
}

/** Whole months from one month start to another. */
const monthsBetween = (from: Day, to: Day) =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));

/**
 * Pure: the months ahead from a usual month and the plan changes. A change counts in the month of its
 * first day, and every month (or every quarter) after it.
 */
export function monthsAhead(
  today: Day,
  usual: { income: number; fixedCosts: number; perDay: number },
  changes: { eventId: string; icon: string; key: string; name: string; amount: number; from: Day; every: 1 | 3 }[],
  months = YEAR_MONTHS,
): MonthAhead[] {
  const first = monthStart(today);
  return Array.from({ length: months }, (_, i) => {
    const month = addMonths(first, i);
    const dayToDay = Math.round(usual.perDay * diffDays(addMonths(month, 1), month));
    const plans = changes
      .filter((ch) => {
        const k = monthsBetween(monthStart(ch.from), month);
        return k >= 0 && k % ch.every === 0;
      })
      .map(({ eventId, icon, key, name, amount }) => ({ eventId, icon, key, name, amount }));
    const left = usual.income - usual.fixedCosts - dayToDay;
    return {
      month,
      income: usual.income,
      fixedCosts: usual.fixedCosts,
      dayToDay,
      plans,
      usual: left,
      leftOver: left + plans.reduce((t, p) => t + p.amount, 0),
    };
  });
}

/** The year ahead for a user: the months, and the plan changes counted in them. */
export async function yearAhead(c: Pick<Client, 'query'>, userId: string, today: Day) {
  const rows = (
    await c.query(
      `SELECT s.direction, abs(s.amount_expected)::float8 AS amount, s.cadence
       FROM recurring_series s JOIN account a ON a.id = s.account_id AND a.in_free_to_spend
       WHERE s.user_id = $1 AND s.status = 'active' AND s.type <> 'transfer'`,
      [userId],
    )
  ).rows as { direction: 'in' | 'out'; amount: number; cadence: string }[];
  const perMonth = (direction: 'in' | 'out') =>
    Math.round(
      rows.filter((r) => r.direction === direction).reduce((t, r) => t + r.amount * (PER_MONTH[r.cadence] ?? 1), 0),
    );
  const changes = await changesAhead(c, userId, today);
  return {
    months: monthsAhead(
      today,
      { income: perMonth('in'), fixedCosts: perMonth('out'), perDay: await dayToDayPerDay(c, userId, today) },
      changes,
    ),
    changes,
  };
}
