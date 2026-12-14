import type { Client } from './db.js';
import { addDays, diffDays, type Day } from './dates.js';

/**
 * The trend of the balance. A balance that follows a salary goes up once a month and slides down
 * until the next one; that heartbeat hides whether you are slowly gaining or losing. The trend is
 * the average balance over the month that ends on each day: every day of the cycle is in it once,
 * so the spike disappears and the direction is left.
 */
export const TREND_WINDOW = 30;

export interface TrendDay {
  date: Day;
  balance: number;
  average: number | null;
  ahead: boolean;
}
export interface Trend {
  window: number;
  days: TrendDay[];
  /** The average today and three months (or as far as history goes, at least one month) back. */
  averageNow: number | null;
  averageBefore: number | null;
  monthsBack: number;
  /** Change of the average per month, over the past and over the days ahead. */
  perMonth: number | null;
  aheadPerMonth: number | null;
}

/** Average over the `window` values ending at each position; nothing until a whole window is there. */
export function movingAverage(values: number[], window = TREND_WINDOW): (number | null)[] {
  let sum = 0;
  return values.map((v, i) => {
    sum += v;
    if (i >= window) sum -= values[i - window];
    return i >= window - 1 ? Math.round(sum / window) : null;
  });
}

/** End-of-day balances of the spendable accounts, oldest first and ending today: today's balance with the transactions taken off again. */
export async function balanceHistory(
  c: Pick<Client, 'query'>,
  userId: string,
  today: Day,
  days: number,
  /** All active accounts instead of only the ones in free to spend. */
  allAccounts = false,
): Promise<{ date: Day; balance: number }[]> {
  const now = Number(
    (
      await c.query(
        `SELECT coalesce(sum(balance), 0)::bigint AS v FROM account WHERE user_id = $1 AND status = 'active' AND (in_free_to_spend OR $2)`,
        [userId, allAccounts],
      )
    ).rows[0].v,
  );
  const first = (
    await c.query(
      `SELECT min(t.booking_date) AS d FROM transaction t JOIN account a ON a.id = t.account_id AND a.status = 'active' AND (a.in_free_to_spend OR $2) WHERE t.user_id = $1`,
      [userId, allAccounts],
    )
  ).rows[0].d as Day | null;
  const start = first && first > addDays(today, -days) ? first : addDays(today, -days);
  const flows = new Map<string, number>(
    (
      await c.query(
        `SELECT t.booking_date AS d, sum(t.amount)::float8 AS flow FROM transaction t JOIN account a ON a.id = t.account_id AND a.status = 'active' AND (a.in_free_to_spend OR $4)
     WHERE t.user_id = $1 AND t.booking_date > $2 AND t.booking_date <= $3 GROUP BY 1`,
        [userId, start, today, allAccounts],
      )
    ).rows.map((r) => [r.d as string, Number(r.flow)]),
  );
  const out: { date: Day; balance: number }[] = [];
  let b = now;
  for (let d = today; d >= start; d = addDays(d, -1)) {
    out.push({ date: d, balance: b });
    b -= flows.get(d) ?? 0;
  }
  return out.reverse();
}

/** Past balances, the projection after them, and the month average over both. */
export function buildTrend(
  history: { date: Day; balance: number }[],
  projection: { date: Day; balance: number }[],
  show = 180,
): Trend {
  const today = history[history.length - 1]?.date;
  // The projection starts today; today itself is taken from the accounts.
  const all = [
    ...history.map((d) => ({ ...d, ahead: false })),
    ...projection.slice(1).map((d) => ({ ...d, ahead: true })),
  ];
  const avg = movingAverage(all.map((d) => d.balance));
  const days = all.map((d, i) => ({ date: d.date, balance: Math.round(d.balance), average: avg[i], ahead: d.ahead }));
  const at = days.findIndex((d) => d.date === today);
  const averageNow = at >= 0 ? days[at].average : null;
  // As far back as there is an average, up to three months, in whole months.
  let monthsBack = 0,
    averageBefore: number | null = null;
  for (const m of [3, 2, 1]) {
    const b = days[at - m * TREND_WINDOW]?.average;
    if (at >= 0 && b != null) {
      monthsBack = m;
      averageBefore = b;
      break;
    }
  }
  const last = days[days.length - 1];
  const aheadDays = last && today ? diffDays(last.date, today) : 0;
  return {
    window: TREND_WINDOW,
    days: days.slice(Math.max(0, at - show)),
    averageNow,
    averageBefore,
    monthsBack,
    perMonth:
      averageNow != null && averageBefore != null ? Math.round((averageNow - averageBefore) / monthsBack) : null,
    aheadPerMonth:
      averageNow != null && last?.average != null && aheadDays >= 14
        ? Math.round(((last.average - averageNow) / aheadDays) * TREND_WINDOW)
        : null,
  };
}
