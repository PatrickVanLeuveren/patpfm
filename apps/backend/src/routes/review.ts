import type { FastifyInstance } from 'fastify';
import { Review, type ContractTypes } from '@patpfm/api-contract';
import { today } from '../dates.js';
import { pool } from '../db.js';
import { lastMonth, periodOf, review } from '../review.js';

/** The review of a month or a year. */
export async function reviewRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get('/api/review', { schema: Review.get.schema }, async (req, reply) => {
    const t = today();
    const p = periodOf(req.query.period ?? lastMonth(t), t);
    if (!p) return reply.code(400).send({ error: 'Give a month or a year that has started', field: 'period' });
    return review(pool, req.userId, t, p);
  });
}
