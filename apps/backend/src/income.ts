/**
 * Income that is not the same every month: a side job, a zero-hours contract, freelance work. Free
 * to spend already counts only income the app expects from a pattern, so money that may or may not
 * come is never spent in advance. What it does not say is what a month looks like. This does: what
 * came in per month over the last six full months, a careful month (the lowest of them), and whether
 * a careful month covers the fixed costs and the usual day-to-day spending. When it does not, the
 * difference is proposed as the safety buffer: what a low month needs from a good one.
 */
import { addMonths, monthStart, type Day } from './dates.js';
import type { Client } from './db.js';

export interface IncomeMonth {
  month: Day;
  income: number;
}
export interface IncomeRhythm {
  /** The full months with bank data, oldest first, six at most. */
  months: IncomeMonth[];
  average: number | null;
  lowest: number | null;
  highest: number | null;
  /** What to count on in a month: the lowest of the months. Null with fewer than three months. */
  careful: number | null;
  /** The lowest month is more than a fifth below the average. */
  varies: boolean;
  /** Fixed costs and usual day-to-day spending per month. */
  monthlyCosts: number;
  /** A careful month minus the monthly costs; negative is short. */
  carefulLeaves: number | null;
  buffer: number;
  /** What a careful month is short, rounded up to €50, when that is more than the buffer set now. */
  suggestedBuffer: number | null;
}

/** Pure: the rhythm from the income per month and what a month costs. */
export function incomeRhythm(months: IncomeMonth[], monthlyCosts: number, buffer: number): IncomeRhythm {
  const enough = months.length >= 3;
  const values = months.map((m) => m.income);
  const average = values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
  const lowest = values.length ? Math.min(...values) : null,
    highest = values.length ? Math.max(...values) : null;
  const careful = enough ? lowest : null;
  const carefulLeaves = careful === null ? null : careful - monthlyCosts;
  const short = carefulLeaves !== null && carefulLeaves < 0 ? Math.ceil(-carefulLeaves / 5000) * 5000 : 0;
  return {
    months,
    average,
    lowest,
    highest,
    careful,
    varies: enough && average !== null && average > 0 && lowest! < average * 0.8,
    monthlyCosts,
    carefulLeaves,
    buffer,
    suggestedBuffer: short > buffer ? short : null,
  };
}

/** What came in per full calendar month on the accounts in free to spend: income, not money moved between own accounts. */
export async function incomeMonths(c: Pick<Client, 'query'>, userId: string, today: Day): Promise<IncomeMonth[]> {
  const thisMonth = monthStart(today);
  const rows = (
    await c.query(
      `SELECT date_trunc('month', t.booking_date)::date::text AS month, sum(t.amount)::float8 AS income
       FROM transaction t JOIN account a ON a.id = t.account_id AND a.in_free_to_spend JOIN category k ON k.id = t.category_id
       WHERE t.user_id = $1 AND t.amount > 0 AND NOT t.is_internal_transfer AND k.kind = 'income' AND t.booking_date >= $2 AND t.booking_date < $3
       GROUP BY 1`,
      [userId, addMonths(thisMonth, -6), thisMonth],
    )
  ).rows as { month: Day; income: number }[];
  // From the first full month with bank data on: a month before the data starts is not a month without income.
  const first = (
    await c.query(
      `SELECT min(t.booking_date)::text AS day FROM transaction t JOIN account a ON a.id = t.account_id AND a.in_free_to_spend WHERE t.user_id = $1`,
      [userId],
    )
  ).rows[0]?.day as Day | null;
  if (!first) return [];
  const out: IncomeMonth[] = [];
  for (let k = 6; k >= 1; k--) {
    const month = addMonths(thisMonth, -k);
    if (month < first) continue;
    out.push({ month, income: Math.round(rows.find((r) => r.month === month)?.income ?? 0) });
  }
  return out;
}
