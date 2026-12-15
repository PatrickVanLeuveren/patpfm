import type { FastifyInstance, FastifyReply } from 'fastify';
import { Pots, type ContractTypes } from '@patpfm/api-contract';
import { today } from '../dates.js';
import { pool, txAnswer } from '../db.js';
import { checkMilestones } from '../goals.js';
import { createPot, keepGoal, move, PotError, pots, removePot, renamePot } from '../pots.js';
import { isUuid } from '../values.js';

/** Answers a problem the user can solve; anything else is an error as everywhere. */
const problem = (reply: FastifyReply, e: unknown) => {
  if (!(e instanceof PotError)) throw e;
  return reply.code(e.status).send({ error: e.message, ...(e.field ? { field: e.field } : {}) });
};

/** Savings pots: the money in a savings account divided over goals and pots. */
export async function potRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get('/api/pots', { schema: Pots.list.schema }, (req) => pots(pool, req.userId));
  api.post('/api/pots', { schema: Pots.create.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      try {
        await createPot(c, req.userId, req.body.accountId, req.body.name, req.body.amount ?? 0);
        return reply.code(201).send(await pots(c, req.userId));
      } catch (e) {
        return problem(reply, e);
      }
    }),
  );
  api.post('/api/pots/move', { schema: Pots.move.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      try {
        const b = req.body;
        const goal = await move(c, req.userId, b.accountId, b.from, b.to, b.amount);
        const nudges = goal ? await checkMilestones(c, req.userId, today()) : 0;
        return reply.send({ ...(await pots(c, req.userId)), nudges });
      } catch (e) {
        return problem(reply, e);
      }
    }),
  );
  api.put('/api/pots/goals/:id', { schema: Pots.keepGoal.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      try {
        return isUuid(req.params.id) && (await keepGoal(c, req.userId, req.params.id, req.body.accountId))
          ? reply.send(await pots(c, req.userId))
          : reply.code(404).send({ error: 'Not found' });
      } catch (e) {
        return problem(reply, e);
      }
    }),
  );
  api.patch('/api/pots/:id', { schema: Pots.rename.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) =>
      isUuid(req.params.id) && (await renamePot(c, req.userId, req.params.id, req.body.name))
        ? reply.send({ ok: true as const })
        : reply.code(404).send({ error: 'Not found' }),
    ),
  );
  api.delete('/api/pots/:id', { schema: Pots.remove.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) =>
      isUuid(req.params.id) && (await removePot(c, req.userId, req.params.id))
        ? reply.send({ ok: true as const })
        : reply.code(404).send({ error: 'Not found' }),
    ),
  );
}
