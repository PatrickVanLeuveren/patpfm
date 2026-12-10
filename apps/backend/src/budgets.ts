/**
 * Category budgets: an amount per financial month for a category (with everything below it),
 * and what that leaves per week for the rest of the month.
 */
import type { FastifyInstance } from 'fastify';
import { addDays, diffDays, today as todayIs, type Day } from './dates.js';
import { pool, tx, type Client } from './db.js';
import { loadFinancialMonths } from './finmonth.js';
import { categoryById, categoryIcon, categoryLabel } from './reference.js';
import { recompute } from './budget.js';

export interface BudgetState { left: number; weekly: number; expected: number; projected: number; status: 'on_track' | 'fast' | 'over' }
/**
 * Where a budget stands on day `dayNo` of a month of `days` days.
 * "Fast" means clearly ahead of an even pace: more than 10% and more than €5 over what an even
 * spread would have used by today. The weekly amount is what is left, spread over the days left.
 */
export function budgetState(amount: number, spent: number, days: number, dayNo: number): BudgetState {
  const d = Math.min(Math.max(1, dayNo), Math.max(1, days));
  const left = amount - spent, daysLeft = Math.max(1, days - d + 1);
  const expected = Math.round((amount * d) / Math.max(1, days));
  return {
    left, expected, projected: Math.round((spent / d) * Math.max(1, days)),
    weekly: left <= 0 ? 0 : Math.min(left, Math.round((left / daysLeft) * 7)),
    status: spent > amount ? 'over' : spent > expected * 1.1 && spent - expected > 500 ? 'fast' : 'on_track',
  };
}

export interface Budget extends BudgetState { id: string; categoryId: string; name: string; icon: string; amount: number; spent: number }
export async function loadBudgets(c: Pick<Client, 'query'>, userId: string, today: Day) {
  const fin = await loadFinancialMonths(c, userId, today, 1);
  const { start, end } = fin.current;
  const days = diffDays(end, start) + 1, dayNo = diffDays(today, start) + 1;
  const rows = (await c.query(
    `SELECT b.id, b.category_id AS "categoryId", b.amount::float8 AS amount,
            (SELECT coalesce(sum(s.amount_sum), 0)::float8 FROM spend_daily s
              WHERE s.user_id = b.user_id AND s.direction = 'out' AND s.day BETWEEN $2 AND $3
                AND b.category_id IN (s.cat_l1, s.cat_l2, s.cat_l3, s.cat_l4)) AS spent
     FROM category_budget b WHERE b.user_id = $1 ORDER BY b.created_at`, [userId, start, today])).rows as { id: string; categoryId: string; amount: number; spent: number }[];
  const budgets: Budget[] = rows.map((r) => ({ ...r, name: categoryLabel(r.categoryId), icon: categoryIcon(r.categoryId), ...budgetState(r.amount, r.spent, days, dayNo) }));
  return { period: { start, end, days, dayNo, daysLeft: days - dayNo + 1 }, budgets };
}

export async function budgetRoutes(api: FastifyInstance) {
  /** The budgets with where they stand, and the categories you could still give one. */
  api.get('/api/budgets', async (req) => {
    const today = todayIs();
    const b = await loadBudgets(pool, req.userId, today);
    const have = new Set(b.budgets.map((x) => x.categoryId));
    // What you usually spend per month, per category of the first two levels, over the last 90 days.
    const usual = (await pool.query(
      `SELECT k.id, (sum(s.amount_sum) / 3)::float8 AS usual FROM spend_daily s
       JOIN category k ON k.id IN (s.cat_l1, s.cat_l2) AND k.kind <> 'transfer'
       WHERE s.user_id = $1 AND s.direction = 'out' AND s.day BETWEEN $2 AND $3 GROUP BY k.id HAVING sum(s.amount_sum) > 0 ORDER BY 2 DESC`,
      [req.userId, addDays(today, -90), addDays(today, -1)])).rows as { id: string; usual: number }[];
    return {
      ...b,
      total: { amount: b.budgets.reduce((t, x) => t + x.amount, 0), spent: b.budgets.reduce((t, x) => t + x.spent, 0) },
      options: usual.filter((u) => !have.has(u.id)).map((u) => ({ id: u.id, name: categoryLabel(u.id), icon: categoryIcon(u.id), usual: Math.round(u.usual) })),
    };
  });

  /** Sets the budget of a category, in cents per financial month. */
  api.put('/api/budgets/:category', async (req, reply) => {
    const { category } = req.params as { category: string };
    const amount = (req.body as { amount?: unknown } | null)?.amount;
    const k = /^[0-9a-f-]{36}$/i.test(category) ? categoryById(category) : undefined;
    if (!k || k.kind === 'transfer') return reply.code(400).send({ error: 'Choose a category of spending' });
    if (!Number.isSafeInteger(amount) || (amount as number) <= 0 || (amount as number) > 1e10) return reply.code(400).send({ error: 'Fill in an amount above zero' });
    return tx(async (c) => {
      await c.query(`INSERT INTO category_budget (user_id, category_id, amount) VALUES ($1,$2,$3) ON CONFLICT (user_id, category_id) DO UPDATE SET amount = EXCLUDED.amount, updated_at = now()`, [req.userId, category, amount]);
      await recompute(c, req.userId, todayIs(), { type: 'settings', detail: { budget: k.name } });
      return { ok: true };
    });
  });

  api.delete('/api/budgets/:category', async (req, reply) => {
    const { category } = req.params as { category: string };
    if (!/^[0-9a-f-]{36}$/i.test(category)) return reply.code(404).send({ error: 'Not found' });
    const n = (await pool.query(`DELETE FROM category_budget WHERE user_id = $1 AND category_id = $2`, [req.userId, category])).rowCount;
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });
}
