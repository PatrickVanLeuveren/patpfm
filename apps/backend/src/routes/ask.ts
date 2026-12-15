import type { FastifyInstance } from 'fastify';
import { Ask, type ContractTypes } from '@patpfm/api-contract';
import { ask, EXAMPLES } from '../ask.js';
import { today } from '../dates.js';
import { pool } from '../db.js';
import { storedFreeToSpend } from '../recompute.js';

/** Ask: a question in plain words, answered from the user's own figures. Nothing is stored. */
export async function askRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get('/api/ask', { schema: Ask.examples.schema }, () => ({ examples: EXAMPLES }));
  api.post('/api/ask', { schema: Ask.ask.schema }, async (req) =>
    ask(pool, req.userId, today(), req.body.question, await storedFreeToSpend(pool, req.userId)),
  );
}
