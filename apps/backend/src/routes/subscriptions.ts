import type { FastifyInstance } from 'fastify';
import { addDays, today as todayIs } from '../dates.js';
import { pool } from '../db.js';
import { loadSubscriptions } from '../subscriptions.js';

export async function subscriptionRoutes(api: FastifyInstance) {
  api.get('/api/subscriptions', async (req) => {
    const subscriptions = await loadSubscriptions(pool, req.userId);
    const income =
      Number(
        (
          await pool.query(
            `SELECT coalesce(sum(s.amount_sum), 0)::float8 AS v FROM spend_daily s JOIN category k ON k.id = s.category_id
      WHERE s.user_id = $1 AND s.direction = 'in' AND k.kind <> 'transfer' AND s.day BETWEEN $2 AND $3`,
            [req.userId, addDays(todayIs(), -90), addDays(todayIs(), -1)],
          )
        ).rows[0].v,
      ) / 3;
    const perMonth = subscriptions.reduce((t, s) => t + s.perMonth, 0);
    return {
      subscriptions,
      perMonth,
      perYear: subscriptions.reduce((t, s) => t + s.perYear, 0),
      shareOfIncome: income > 0 ? Math.round((perMonth / income) * 1000) / 10 : null,
      risen: subscriptions.filter((s) => s.price).length,
    };
  });
}
