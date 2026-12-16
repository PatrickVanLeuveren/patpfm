import type { FastifyInstance } from 'fastify';
import { Afford, type ContractTypes } from '@patpfm/api-contract';
import { AFFORD_DAYS, afford } from '../afford.js';
import { addDays, today, type Day } from '../dates.js';
import { pool } from '../db.js';
import { t } from '../i18n.js';
import { storedFreeToSpend } from '../recompute.js';

export async function affordRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  /** Checks one amount on one day against the predicted balance. Nothing is stored. */
  api.post('/api/afford', { schema: Afford.check.schema }, async (req, reply) => {
    const day = today(),
      on = req.body.on as Day;
    if (on < day) return reply.code(400).send({ error: 'Choose today or a later day', field: 'on' });
    if (on > addDays(day, AFFORD_DAYS))
      return reply.code(400).send({
        error: t('The app predicts your balance about three months ahead: choose a day up to {day}', {
          day: addDays(day, AFFORD_DAYS),
        }),
        field: 'on',
      });
    return afford(pool, req.userId, day, { amount: req.body.amount, on }, await storedFreeToSpend(pool, req.userId));
  });
}
