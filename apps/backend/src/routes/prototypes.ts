import type { FastifyInstance } from 'fastify';
import { Reference, type ContractTypes } from '@patpfm/api-contract';
import { recompute } from '../recompute.js';
import { today } from '../dates.js';
import { tx } from '../db.js';
import { prototypeList, prototype, PROTOTYPES, clearData, finishPrototype, loadPrototype } from '../prototypes.js';

export async function prototypeRoutes(api: FastifyInstance) {
  const web = api.withTypeProvider<ContractTypes>();
  web.get('/api/prototypes', { schema: Reference.prototypes.schema }, async () => prototypeList());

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
      if (p) await finishPrototype(c, req.userId, p, today(), recompute);
      return { prototype: p?.key ?? null, ...loaded };
    });
  });
}
