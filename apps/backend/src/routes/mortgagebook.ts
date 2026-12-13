import type { FastifyInstance } from 'fastify';
import { today } from '../dates.js';
import { pool, tx } from '../db.js';
import { extraRepayment, HomeError, mortgageBook, readHome, type Home } from '../mortgagebook.js';

export function mortgageBookRoutes(api: FastifyInstance) {
  api.get('/api/mortgage', async (req) => mortgageBook(pool, req.userId, today()));

  /** What an extra repayment on a part does, and what can be repaid without a fee this year. */
  api.get('/api/mortgage/extra', async (req, reply) => {
    const q = req.query as { part?: string; amount?: string };
    if (!q.part || !/^[0-9a-f-]{36}$/i.test(q.part))
      return reply.code(400).send({ error: 'Choose a loan part', field: 'part' });
    const r = await extraRepayment(pool, req.userId, q.part, Number(q.amount), today());
    if ('error' in r)
      return reply
        .code((r as { status: number }).status)
        .send({ error: r.error, ...('field' in r ? { field: r.field } : {}) });
    return r;
  });

  /** The home the mortgage is secured on: its value, WOZ, NHG, energy label and year built. */
  api.put('/api/mortgage/home', async (req, reply) => {
    let h: Home;
    try {
      h = readHome(req.body, today());
    } catch (e) {
      if (e instanceof HomeError) return reply.code(400).send({ error: e.message, field: e.field });
      throw e;
    }
    await tx(async (c) =>
      c.query(
        `INSERT INTO home_collateral (user_id, name, market_value, valued_on, valuation, woz_value, woz_year, nhg, energy_label, built_year, example)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false)
       ON CONFLICT (user_id) DO UPDATE SET name = EXCLUDED.name, market_value = EXCLUDED.market_value, valued_on = EXCLUDED.valued_on, valuation = EXCLUDED.valuation,
         woz_value = EXCLUDED.woz_value, woz_year = EXCLUDED.woz_year, nhg = EXCLUDED.nhg, energy_label = EXCLUDED.energy_label, built_year = EXCLUDED.built_year,
         example = false, updated_at = now()`,
        [
          req.userId,
          h.name,
          h.marketValue,
          h.valuedOn,
          h.valuation,
          h.wozValue,
          h.wozYear,
          h.nhg,
          h.energyLabel,
          h.builtYear,
        ],
      ),
    );
    return { ok: true };
  });

  /** Forgets the home. */
  api.delete('/api/mortgage/home', async (req, reply) => {
    const r = await tx(async (c) => c.query(`DELETE FROM home_collateral WHERE user_id = $1`, [req.userId]));
    return r.rowCount ? { ok: true } : reply.code(404).send({ error: 'No home filled in' });
  });
}
