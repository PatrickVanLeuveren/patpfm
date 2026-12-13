import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import { loadBudgets } from '../budgets.js';
import { today as todayIs, addDays } from '../dates.js';
import { pool, tx } from '../db.js';
import { categoryLabel, categoryIcon, categoryById } from '../reference.js';

export async function budgetRoutes(api: FastifyInstance) {
  /** The budgets with where they stand, and the categories you could still give one. */
  api.get('/api/budgets', async (req) => {
    const today = todayIs();
    const b = await loadBudgets(pool, req.userId, today);
    const have = new Set(b.budgets.map((x) => x.categoryId));
    // What you usually spend per month, per category of the first two levels, over the last 90 days.
    const usual = (
      await pool.query(
        `SELECT k.id, (sum(s.amount_sum) / 3)::float8 AS usual FROM spend_daily s
       JOIN category k ON k.id IN (s.cat_l1, s.cat_l2) AND k.kind <> 'transfer'
       WHERE s.user_id = $1 AND s.direction = 'out' AND s.day BETWEEN $2 AND $3 GROUP BY k.id HAVING sum(s.amount_sum) > 0 ORDER BY 2 DESC`,
        [req.userId, addDays(today, -90), addDays(today, -1)],
      )
    ).rows as { id: string; usual: number }[];
    return {
      ...b,
      total: { amount: b.budgets.reduce((t, x) => t + x.amount, 0), spent: b.budgets.reduce((t, x) => t + x.spent, 0) },
      options: usual
        .filter((u) => !have.has(u.id))
        .map((u) => ({ id: u.id, name: categoryLabel(u.id), icon: categoryIcon(u.id), usual: Math.round(u.usual) })),
    };
  });

  /** Sets the budget of a category, in cents per financial month. */
  api.put('/api/budgets/:category', async (req, reply) => {
    const { category } = req.params as { category: string };
    const amount = (req.body as { amount?: unknown } | null)?.amount;
    const k = /^[0-9a-f-]{36}$/i.test(category) ? categoryById(category) : undefined;
    if (!k || k.kind === 'transfer') return reply.code(400).send({ error: 'Choose a category of spending' });
    if (!Number.isSafeInteger(amount) || (amount as number) <= 0 || (amount as number) > 1e10)
      return reply.code(400).send({ error: 'Fill in an amount above zero' });
    return tx(async (c) => {
      await c.query(
        `INSERT INTO category_budget (user_id, category_id, amount) VALUES ($1,$2,$3) ON CONFLICT (user_id, category_id) DO UPDATE SET amount = EXCLUDED.amount, updated_at = now()`,
        [req.userId, category, amount],
      );
      await recompute(c, req.userId, todayIs(), { type: 'settings', detail: { budget: k.name } });
      return { ok: true };
    });
  });

  api.delete('/api/budgets/:category', async (req, reply) => {
    const { category } = req.params as { category: string };
    if (!/^[0-9a-f-]{36}$/i.test(category)) return reply.code(404).send({ error: 'Not found' });
    const n = (
      await pool.query(`DELETE FROM category_budget WHERE user_id = $1 AND category_id = $2`, [req.userId, category])
    ).rowCount;
    return n ? { ok: true } : reply.code(404).send({ error: 'Not found' });
  });
}
