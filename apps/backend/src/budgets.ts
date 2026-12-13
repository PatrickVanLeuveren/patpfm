/**
 * Category budgets: an amount per financial month for a category (with everything below it),
 * and what that leaves per week for the rest of the month.
 */
import { diffDays, type Day } from './dates.js';
import { type Client } from './db.js';
import { loadFinancialMonths } from './finmonth.js';
import { categoryIcon, categoryLabel } from './reference.js';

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
