import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import { today } from '../dates.js';
import { tx } from '../db.js';
import { warnInsurance } from '../insurance.js';
import { warnLoans } from '../loans.js';
import { warnEndingPatterns } from '../patterns.js';
import { warnMortgages } from '../products.js';
import {
  prototypeList,
  prototype,
  PROTOTYPES,
  clearData,
  loadPrototype,
  sampleDetails,
  sampleProducts,
} from '../prototypes.js';

export async function prototypeRoutes(api: FastifyInstance) {
  api.get('/api/prototypes', async () => prototypeList());

  /** Starts the signed-in user again: with the example data of a prototype, or empty. */
  api.post('/api/data/reset', async (req, reply) => {
    const b = (req.body ?? {}) as { prototype?: unknown };
    const p = b.prototype == null || b.prototype === '' ? null : prototype(b.prototype);
    if (p === undefined)
      return reply.code(400).send({
        error: `Choose one of: ${PROTOTYPES.map((x) => x.key).join(', ')}, or leave it out to empty your data`,
      });
    return tx(async (c) => {
      await c.query(`SELECT 1 FROM app_user WHERE id = $1 FOR UPDATE`, [req.userId]);
      await clearData(c, req.userId, !!p);
      const loaded = p ? await loadPrototype(c, req.userId, p, today()) : { accounts: 0, transactions: 0, goals: 0 };
      await recompute(c, req.userId, today(), { type: 'initial' });
      if (
        p &&
        (await sampleDetails(c, req.userId, p, today())) +
          (p.products?.length || p.collateral ? await sampleProducts(c, req.userId, p, today()) : 0)
      ) {
        await recompute(c, req.userId, today(), { type: 'settings', detail: { products: 'example' } });
        await warnMortgages(c, req.userId, today());
        await warnInsurance(c, req.userId, today());
        await warnLoans(c, req.userId, today());
      }
      // After the example user's own details, so the nudge says what the payment is for.
      if (p) await warnEndingPatterns(c, req.userId, today());
      return { prototype: p?.key ?? null, ...loaded };
    });
  });
}
