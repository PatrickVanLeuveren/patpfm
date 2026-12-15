import type { FastifyInstance } from 'fastify';
import { Challenges, type ContractTypes } from '@patpfm/api-contract';
import { ChallengeError, challenges, startChallenge, stopChallenge } from '../challenges.js';
import { today } from '../dates.js';
import { pool, txAnswer } from '../db.js';
import { isUuid } from '../values.js';

/** Challenges: what runs, what can be started, and how the earlier ones ended. */
export async function challengeRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get('/api/challenges', { schema: Challenges.list.schema }, (req) => challenges(pool, req.userId, today()));
  api.post('/api/challenges', { schema: Challenges.start.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      try {
        await startChallenge(c, req.userId, today(), req.body.kind);
        return reply.code(201).send(await challenges(c, req.userId, today()));
      } catch (e) {
        if (e instanceof ChallengeError) return reply.code(409).send({ error: e.message });
        throw e;
      }
    }),
  );
  api.delete('/api/challenges/:id', { schema: Challenges.stop.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) =>
      isUuid(req.params.id) && (await stopChallenge(c, req.userId, req.params.id))
        ? reply.send({ ok: true as const })
        : reply.code(404).send({ error: 'Not found' }),
    ),
  );
}
