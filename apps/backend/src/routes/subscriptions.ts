import type { FastifyInstance } from 'fastify';
import { Subscriptions, type ContractTypes } from '@patpfm/api-contract';
import { today } from '../dates.js';
import { pool, txAnswer } from '../db.js';
import { t } from '../i18n.js';
import { addTrial, answerSubscription, removeTrial, subscriptionHub } from '../subscriptions.js';
import { isUuid } from '../values.js';

/** Subscriptions: what they cost, whether you still use them, cancelling, and free trials. */
export async function subscriptionRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get('/api/subscriptions', { schema: Subscriptions.list.schema }, (req) =>
    subscriptionHub(pool, req.userId, today()),
  );
  api.put('/api/subscriptions/:id', { schema: Subscriptions.answer.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) =>
      isUuid(req.params.id) && (await answerSubscription(c, req.userId, req.params.id, req.body, today()))
        ? reply.send(await subscriptionHub(c, req.userId, today()))
        : reply.code(404).send({ error: 'Not found' }),
    ),
  );
  api.post('/api/subscriptions/trials', { schema: Subscriptions.addTrial.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      const b = req.body;
      if (b.endsOn < today())
        return reply.code(400).send({ error: t('A trial that already ended cannot be added'), field: 'endsOn' });
      await addTrial(c, req.userId, {
        name: b.name,
        endsOn: b.endsOn,
        amount: b.amount,
        cadence: b.cadence ?? 'monthly',
      });
      return reply.code(201).send(await subscriptionHub(c, req.userId, today()));
    }),
  );
  api.delete('/api/subscriptions/trials/:id', { schema: Subscriptions.removeTrial.schema }, async (req, reply) =>
    isUuid(req.params.id) && (await removeTrial(pool, req.userId, req.params.id))
      ? { ok: true as const }
      : reply.code(404).send({ error: 'Not found' }),
  );
}
