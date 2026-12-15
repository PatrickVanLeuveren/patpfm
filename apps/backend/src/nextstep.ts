/**
 * One step when the balance is sliding. The trend on the Outlook says whether the level of the
 * balance goes down from month to month; this names one thing to do about it, with what it saves a
 * month: a budget on the category of everyday spending that grew most, at what the user used to
 * spend there. When no category grew, it points at the subscriptions, with what they cost together.
 * The app proposes; the user decides. No step when the balance is not falling.
 */
import { EVERYDAY_JOIN_SQL, EVERYDAY_SQL, NO_FIXED_COSTS_SQL } from './budgets.js';
import { addDays, type Day } from './dates.js';
import type { Client } from './db.js';
import { categoryIcon, categoryLabel } from './reference.js';
import { loadSubscriptions } from './subscriptions.js';
import { TREND_WINDOW, balanceHistory, buildTrend } from './trend.js';

/** A fall of less than this a month is not called falling. */
export const FALLING_FROM = 2000;
/** A category grew when this much more went out in 30 days than usual. */
export const GREW_FROM = 2000;

export interface Grown {
  categoryId: string;
  /** The last 30 days. */
  now: number;
  /** A usual 30 days: the 90 days before, divided by three. */
  usual: number;
}
export type NextStep =
  | {
      kind: 'budget';
      categoryId: string;
      name: string;
      icon: string;
      now: number;
      usual: number;
      /** The budget to set: the usual amount, rounded up to €10. */
      amount: number;
      /** What it saves a month when spending goes back to usual. */
      saves: number;
    }
  | { kind: 'subscriptions'; count: number; perMonth: number };

/** Pure: the category that grew most, when one grew enough and the user spent there before. */
export function grewMost(rows: Grown[]): Grown | null {
  const grown = rows
    .filter((r) => r.usual > 0 && r.now - r.usual >= GREW_FROM)
    .sort((a, b) => b.now - b.usual - (a.now - a.usual) || a.categoryId.localeCompare(b.categoryId));
  return grown[0] ?? null;
}

export async function nextStep(
  c: Pick<Client, 'query'>,
  userId: string,
  today: Day,
): Promise<{ perMonth: number | null; falling: boolean; step: NextStep | null }> {
  const trend = buildTrend(await balanceHistory(c, userId, today, 4 * TREND_WINDOW), []);
  const perMonth = trend.perMonth;
  if (perMonth === null || perMonth > -FALLING_FROM) return { perMonth, falling: false, step: null };
  const rows = (
    await c.query(
      `SELECT k.id AS "categoryId", coalesce(sum(s.amount_sum) FILTER (WHERE s.day > $3), 0)::float8 AS now,
              (coalesce(sum(s.amount_sum) FILTER (WHERE s.day <= $3), 0) / 3)::float8 AS usual
       FROM spend_daily s ${EVERYDAY_JOIN_SQL}
       WHERE s.user_id = $1 AND s.direction = 'out' AND s.day > $2 AND s.day <= $4 AND ${EVERYDAY_SQL}
         AND NOT EXISTS (SELECT 1 FROM category_budget b WHERE b.user_id = $1 AND b.category_id IN (s.cat_l1, s.cat_l2, s.cat_l3, s.cat_l4))
       GROUP BY k.id HAVING ${NO_FIXED_COSTS_SQL}`,
      [userId, addDays(today, -120), addDays(today, -30), today],
    )
  ).rows as Grown[];
  const g = grewMost(rows);
  if (g)
    return {
      perMonth,
      falling: true,
      step: {
        kind: 'budget',
        categoryId: g.categoryId,
        name: categoryLabel(g.categoryId),
        icon: categoryIcon(g.categoryId),
        now: Math.round(g.now),
        usual: Math.round(g.usual),
        amount: Math.max(1000, Math.ceil(g.usual / 1000) * 1000),
        saves: Math.round(g.now - g.usual),
      },
    };
  const subs = await loadSubscriptions(c, userId);
  return {
    perMonth,
    falling: true,
    step: subs.length
      ? { kind: 'subscriptions', count: subs.length, perMonth: Math.round(subs.reduce((t, s) => t + s.perMonth, 0)) }
      : null,
  };
}
