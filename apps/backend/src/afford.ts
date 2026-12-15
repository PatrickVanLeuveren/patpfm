/**
 * "Can I afford this?": one amount on one day, checked against the predicted balance. The payment is
 * put into the outlook for the check only; nothing is stored. The answer is yes when the lowest
 * balance from that day on stays at or above the safety buffer, tight when it stays above zero, no
 * when it goes below zero. Before the next income it also says whether the amount fits free to
 * spend, which keeps apart what is set aside for goals and bills.
 */
import type { Client } from './db.js';
import { addDays, diffDays, type Day } from './dates.js';
import { HORIZON_DAYS } from './forecast.js';
import { projectBalance } from './projection.js';

/** How far ahead a day can be checked: what the forecast covers, less a week to see what follows. */
export const AFFORD_DAYS = HORIZON_DAYS - 7;

export type Verdict = 'yes' | 'tight' | 'no';
export interface AffordAnswer {
  amount: number;
  on: Day;
  verdict: Verdict;
  /** The lowest predicted balance from the day on, with the payment. */
  lowest: { date: Day; balance: number };
  /** The same without the payment. */
  lowestWithout: { date: Day; balance: number };
  buffer: number;
  /** The most that could be paid on that day with the balance staying at or above the buffer; 0 when nothing can. */
  room: number;
  /** The last day looked at. */
  until: Day;
  /** Free to spend now, when the day is before the next income; null after it. */
  freeToSpend: number | null;
  /** Whether the amount fits free to spend; null when the day is after the next income. */
  withinFreeToSpend: boolean | null;
  dayToDayPerDay: number;
}

const lowestFrom = (line: { date: Day; balance: number }[], from: Day) => {
  const low = line.filter((p) => p.date >= from).reduce((a, b) => (b.balance < a.balance ? b : a));
  return { date: low.date, balance: Math.round(low.balance) };
};

/** The check itself, from what the outlook already knows. `amount` is positive, in cents. */
export function affordCheck(o: {
  today: Day;
  amount: number;
  on: Day;
  balance: number;
  items: { date: Day; amount: number; status: string }[];
  perDay: number;
  buffer: number;
  freeToSpend: { amount: number; periodEnd: Day } | null;
}): AffordAnswer {
  const days = Math.min(HORIZON_DAYS, Math.max(diffDays(o.on, o.today) + 31, 60));
  const without = projectBalance(o.today, o.balance, o.items, o.perDay, days);
  const withIt = projectBalance(
    o.today,
    o.balance,
    [...o.items, { date: o.on, amount: -o.amount, status: 'expected' }],
    o.perDay,
    days,
  );
  const lowest = lowestFrom(withIt, o.on),
    lowestWithout = lowestFrom(without, o.on),
    buffer = Math.max(o.buffer, 0);
  const beforeIncome = !!o.freeToSpend && o.on < o.freeToSpend.periodEnd;
  return {
    amount: o.amount,
    on: o.on,
    verdict: lowest.balance >= buffer ? 'yes' : lowest.balance >= 0 ? 'tight' : 'no',
    lowest,
    lowestWithout,
    buffer,
    room: Math.max(0, Math.floor(lowestWithout.balance - buffer)),
    until: addDays(o.today, days),
    freeToSpend: beforeIncome ? Math.round(o.freeToSpend!.amount) : null,
    withinFreeToSpend: beforeIncome ? o.amount <= o.freeToSpend!.amount : null,
    dayToDayPerDay: Math.round(o.perDay),
  };
}

/** Loads what the outlook counts with (the accounts in free to spend and what is expected on them) and checks. */
export async function afford(
  c: Pick<Client, 'query'>,
  userId: string,
  today: Day,
  ask: { amount: number; on: Day },
  fts: { amount: number; periodEnd: Day; breakdown: { dayToDayPerDay: number; buffer: number } } | null,
): Promise<AffordAnswer> {
  const balance = Number(
    (
      await c.query(
        `SELECT coalesce(sum(balance), 0)::float8 AS b FROM account WHERE user_id = $1 AND in_free_to_spend AND status = 'active'`,
        [userId],
      )
    ).rows[0].b,
  );
  const items = (
    await c.query(
      `SELECT f.expected_date AS date, f.amount_expected::float8 AS amount, f.status
       FROM forecast_item f JOIN account a ON a.id = f.account_id AND a.status = 'active' AND a.in_free_to_spend
       WHERE f.user_id = $1 AND f.expected_date <= $2`,
      [userId, addDays(today, HORIZON_DAYS)],
    )
  ).rows as { date: Day; amount: number; status: string }[];
  return affordCheck({
    today,
    ...ask,
    balance,
    items,
    perDay: fts?.breakdown.dayToDayPerDay ?? 0,
    buffer: fts?.breakdown.buffer ?? 0,
    freeToSpend: fts,
  });
}
