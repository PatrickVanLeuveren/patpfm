/**
 * The page of one merchant, for one user: what they paid there this month, this year and last year,
 * per month over the last twelve, the recurring payments the app follows there and the latest payments.
 * The merchant itself (name, logo, place) is shared by all users; every figure is the user's own.
 */
import type { Client } from './db.js';
import type { Day } from './dates.js';
import { MERCHANT_COLS, merchantOut } from './merchants.js';
import { SERIES_NAME } from './recurring.js';
import { UNKNOWN_MERCHANT } from './reference.js';

type Db = Pick<Client, 'query'>;

/** The last `n` calendar months as `YYYY-MM`, oldest first, the month of `today` last. */
export function lastMonths(today: Day, n: number): string[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return Array.from({ length: n }, (_, i) => {
    const at = year * 12 + (month - 1) - (n - 1 - i);
    return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}`;
  });
}

export interface MonthRow {
  month: string;
  amount: number;
  count: number;
  received: number;
}

/** The totals of the page from what was paid per calendar month. */
export function totals(today: Day, rows: MonthRow[]) {
  const year = Number(today.slice(0, 4));
  const by = new Map(rows.map((r) => [r.month, r]));
  const months = lastMonths(today, 12).map((month) => ({
    month,
    amount: by.get(month)?.amount ?? 0,
    count: by.get(month)?.count ?? 0,
  }));
  const inYear = (y: number) => rows.filter((r) => r.month.startsWith(`${y}-`)).reduce((sum, r) => sum + r.amount, 0);
  const paid = months.reduce((sum, m) => sum + m.amount, 0);
  const times = months.reduce((sum, m) => sum + m.count, 0);
  return {
    year,
    thisMonth: months[months.length - 1].amount,
    thisYear: inYear(year),
    lastYear: inYear(year - 1),
    average: times ? Math.round(paid / times) : null,
    received: months.reduce((sum, m) => sum + (by.get(m.month)?.received ?? 0), 0),
    months,
  };
}

export async function merchantOverview(c: Db, userId: string, today: Day, id: string) {
  if (id === UNKNOWN_MERCHANT) return null;
  const m = (await c.query(`SELECT ${MERCHANT_COLS} FROM merchant m WHERE m.id = $1`, [id])).rows[0];
  if (!m) return null;
  const shown = merchantOut(m);
  const mine = `user_id = $1 AND merchant_id = $2 AND status <> 'reversed'`;
  const { rows: perMonth } = await c.query<MonthRow>(
    `SELECT to_char(booking_date, 'YYYY-MM') AS month,
            coalesce(sum(-amount - shared_out) FILTER (WHERE amount < 0), 0)::bigint AS amount,
            (count(*) FILTER (WHERE amount < 0))::int AS count,
            coalesce(sum(amount) FILTER (WHERE amount > 0), 0)::bigint AS received
       FROM transaction WHERE ${mine} AND booking_date >= $3 GROUP BY 1`,
    [userId, id, `${Number(today.slice(0, 4)) - 1}-01-01`],
  );
  const { rows: all } = await c.query<{ count: number; first: Day | null; last: Day | null }>(
    `SELECT (count(*) FILTER (WHERE amount < 0))::int AS count, min(booking_date) FILTER (WHERE amount < 0) AS first,
            max(booking_date) FILTER (WHERE amount < 0) AS last
       FROM transaction WHERE ${mine}`,
    [userId, id],
  );
  const { rows: recurring } = await c.query<{
    id: string;
    name: string;
    cadence: string;
    amount: number;
    next: Day | null;
  }>(
    `SELECT s.id, ${SERIES_NAME} AS name, s.cadence, abs(s.amount_expected)::bigint AS amount, s.next_expected AS next
       FROM recurring_series s LEFT JOIN merchant m ON m.id = s.merchant_id
      WHERE s.user_id = $1 AND s.merchant_id = $2 AND s.status = 'active' AND s.next_expected IS NOT NULL
      ORDER BY abs(s.amount_expected) DESC, s.id`,
    [userId, id],
  );
  const { rows: payments } = await c.query<{ id: string; day: Day; amount: number; description: string }>(
    `SELECT id, booking_date AS day, amount::bigint AS amount, coalesce(description, '') AS description
       FROM transaction WHERE ${mine} ORDER BY booking_date DESC, id LIMIT 10`,
    [userId, id],
  );
  return {
    merchant: {
      id: shown.id as string,
      name: shown.name as string,
      logoUrl: (shown.logoUrl ?? null) as string | null,
      website: (shown.website ?? null) as string | null,
      address: (shown.address ?? null) as string | null,
      city: (shown.city ?? null) as string | null,
      latitude: shown.latitude == null ? null : Number(shown.latitude),
      longitude: shown.longitude == null ? null : Number(shown.longitude),
      category: shown.category ? String(shown.category) : null,
      icon: shown.icon ? String(shown.icon) : null,
    },
    ...all[0],
    ...totals(today, perMonth),
    recurring,
    payments,
  };
}
