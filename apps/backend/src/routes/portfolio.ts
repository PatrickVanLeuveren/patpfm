import type { FastifyInstance } from 'fastify';
import { today } from '../dates.js';
import { pool, tx } from '../db.js';
import { FundsError, portfolio, readFunds, type FundSplit } from '../portfolio.js';

export function portfolioRoutes(api: FastifyInstance) {
  api.get('/api/investments', async (req) => portfolio(pool, req.userId, today()));

  /** How the deposits of a plan are split over funds; an empty list forgets the split. */
  api.put('/api/investments/:id/funds', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) return reply.code(400).send({ error: 'Unknown plan' });
    let funds: FundSplit[] | null;
    try {
      funds = readFunds((req.body as { funds?: unknown } | null)?.funds);
    } catch (e) {
      if (e instanceof FundsError) return reply.code(400).send({ error: e.message, field: 'funds' });
      throw e;
    }
    const n = await tx(
      async (c) =>
        (
          await c.query(
            `UPDATE financial_product SET facts = jsonb_set(facts, '{funds}', $3::jsonb) WHERE user_id = $1 AND series_id = $2 AND kind = 'investment' AND status = 'active'`,
            [req.userId, id, JSON.stringify(funds)],
          )
        ).rowCount,
    );
    return n ? { ok: true, funds } : reply.code(404).send({ error: 'No investment plan on this pattern' });
  });
}
