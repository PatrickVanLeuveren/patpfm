/**
 * Category budgets: an amount per financial month for a category (with everything below it),
 * and what that leaves per week for the rest of the month.
 */
import { addDays, diffDays, type Day } from './dates.js';
import { type Client } from './db.js';
import { loadFinancialMonths } from './finmonth.js';
import { FIXED_COST_CATEGORIES } from './recurring.js';
import { UNCATEGORISED, categoryIcon, categoryLabel } from './reference.js';

export interface BudgetState {
  left: number;
  weekly: number;
  expected: number;
  projected: number;
  status: 'on_track' | 'fast' | 'over';
}
/**
 * Where a budget stands on day `dayNo` of a month of `days` days.
 * "Fast" means clearly ahead of an even pace: more than 10% and more than €5 over what an even
 * spread would have used by today. The weekly amount is what is left, spread over the days left.
 */
export function budgetState(amount: number, spent: number, days: number, dayNo: number): BudgetState {
  const d = Math.min(Math.max(1, dayNo), Math.max(1, days));
  const left = amount - spent,
    daysLeft = Math.max(1, days - d + 1);
  const expected = Math.round((amount * d) / Math.max(1, days));
  return {
    left,
    expected,
    projected: Math.round((spent / d) * Math.max(1, days)),
    weekly: left <= 0 ? 0 : Math.min(left, Math.round((left / daysLeft) * 7)),
    status: spent > amount ? 'over' : spent > expected * 1.1 && spent - expected > 500 ? 'fast' : 'on_track',
  };
}

export interface Budget extends BudgetState {
  id: string;
  categoryId: string;
  name: string;
  icon: string;
  amount: number;
  spent: number;
}
export async function loadBudgets(c: Pick<Client, 'query'>, userId: string, today: Day) {
  const fin = await loadFinancialMonths(c, userId, today, 1);
  const { start, end } = fin.current;
  const days = diffDays(end, start) + 1,
    dayNo = diffDays(today, start) + 1;
  const rows = (
    await c.query(
      `SELECT b.id, b.category_id AS "categoryId", b.amount::float8 AS amount,
            (SELECT coalesce(sum(s.amount_sum), 0)::float8 FROM spend_daily s
              WHERE s.user_id = b.user_id AND s.direction = 'out' AND s.day BETWEEN $2 AND $3
                AND b.category_id IN (s.cat_l1, s.cat_l2, s.cat_l3, s.cat_l4)) AS spent
     FROM category_budget b WHERE b.user_id = $1 ORDER BY b.created_at`,
      [userId, start, today],
    )
  ).rows as { id: string; categoryId: string; amount: number; spent: number }[];
  const budgets: Budget[] = rows.map((r) => ({
    ...r,
    name: categoryLabel(r.categoryId),
    icon: categoryIcon(r.categoryId),
    ...budgetState(r.amount, r.spent, days, dayNo),
  }));
  return { period: { start, end, days, dayNo, daysLeft: days - dayNo + 1 }, budgets };
}

export interface ProposedBudget {
  categoryId: string;
  name: string;
  icon: string;
  /** What went out here per month, over the last 90 days. */
  usual: number;
  /** The budget proposed: the usual amount, rounded up to €10. */
  amount: number;
}
/**
 * SQL: everyday spending, for a row of `spend_daily` as `s` with the category it is shown under as
 * `k` and its own category as `lk`: no transfer, and with a category. `NO_FIXED_COSTS_SQL` goes in
 * the HAVING: a category with a fixed cost below it (the health insurance under Health, the car
 * insurance under Car) is left out as a whole, because a budget counts everything below its category.
 */
const EVERYDAY_SQL = `k.kind = 'expense' AND lk.path::text <> '${UNCATEGORISED}'`;
export const NO_FIXED_COSTS_SQL = `NOT bool_or(coalesce(lk.path <@ ARRAY[${FIXED_COST_CATEGORIES.map((p) => `'${p}'`).join(', ')}]::ltree[], false))`;
/** SQL: the joins that go with `EVERYDAY_SQL`. */
export const EVERYDAY_JOIN_SQL = `JOIN category k ON k.id = coalesce(s.cat_l2, s.cat_l1) JOIN category lk ON lk.id = s.category_id`;
export { EVERYDAY_SQL };

/**
 * Budgets the app proposes: the four categories of everyday spending where most goes out, each at
 * what the user usually spends there in a month. Not for fixed costs (rent, insurance,
 * subscriptions), not for a category that has a budget already (or whose parent or child has one),
 * and only with two months of spending to go by.
 */
export async function proposedBudgets(c: Pick<Client, 'query'>, userId: string, today: Day): Promise<ProposedBudget[]> {
  const from = addDays(today, -90);
  const first = (
    await c.query(`SELECT min(day)::text AS day FROM spend_daily WHERE user_id = $1 AND direction = 'out'`, [userId])
  ).rows[0]?.day as Day | null;
  if (!first || first > addDays(today, -60)) return [];
  const rows = (
    await c.query(
      `SELECT k.id, (sum(s.amount_sum) / 3)::float8 AS usual
       FROM spend_daily s ${EVERYDAY_JOIN_SQL}
       WHERE s.user_id = $1 AND s.direction = 'out' AND s.day BETWEEN $2 AND $3 AND ${EVERYDAY_SQL}
         AND NOT EXISTS (SELECT 1 FROM category_budget b WHERE b.user_id = $1 AND b.category_id IN (s.cat_l1, s.cat_l2, s.cat_l3, s.cat_l4))
       GROUP BY k.id HAVING sum(s.amount_sum) / 3 >= 2500 AND ${NO_FIXED_COSTS_SQL} ORDER BY 2 DESC, k.id LIMIT 4`,
      [userId, from, addDays(today, -1)],
    )
  ).rows as { id: string; usual: number }[];
  return rows.map((r) => ({
    categoryId: r.id,
    name: categoryLabel(r.id),
    icon: categoryIcon(r.id),
    usual: Math.round(r.usual),
    amount: Math.ceil(r.usual / 1000) * 1000,
  }));
}

/** Sets the proposed budgets; gives how many were set. */
export async function setProposedBudgets(c: Pick<Client, 'query'>, userId: string, today: Day): Promise<number> {
  const list = await proposedBudgets(c, userId, today);
  for (const b of list)
    await c.query(
      `INSERT INTO category_budget (user_id, category_id, amount) VALUES ($1,$2,$3) ON CONFLICT (user_id, category_id) DO NOTHING`,
      [userId, b.categoryId, b.amount],
    );
  return list.length;
}
