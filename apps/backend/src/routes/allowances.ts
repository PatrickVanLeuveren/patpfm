import type { FastifyInstance } from 'fastify';
import { Allowances, type ContractTypes } from '@patpfm/api-contract';
import { allowances, answerAllowance } from '../allowances.js';
import { today } from '../dates.js';
import { pool } from '../db.js';

/** The allowances check: which of care, rent and childcare allowance someone gets or may be missing. */
export async function allowanceRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get(
    '/api/allowances',
    { schema: Allowances.get.schema },
    async (req) => (await allowances(pool, req.userId, today())).check,
  );
  api.post('/api/allowances/answer', { schema: Allowances.answer.schema }, async (req) => {
    await answerAllowance(pool, req.userId, today(), req.body.kind, req.body.answer);
    return { ok: true as const };
  });
}
