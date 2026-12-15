import type { FastifyInstance, FastifyReply } from 'fastify';
import { NetWorth, type ContractTypes } from '@patpfm/api-contract';
import { today } from '../dates.js';
import { pool } from '../db.js';
import { addItem, changeItem, netWorth, readItem, removeItem, WorthError, type OwnItem } from '../networth.js';
import { isUuid } from '../values.js';

/** What you own and owe: what the app sees, and what the user adds to it. */
export async function netWorthRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  /** The item as accepted, or null after answering 400. */
  const read = (body: OwnItem, reply: FastifyReply) => {
    try {
      return readItem(body);
    } catch (e) {
      if (!(e instanceof WorthError)) throw e;
      reply.code(400).send({ error: e.message, field: e.field });
      return null;
    }
  };
  api.get('/api/net-worth', { schema: NetWorth.get.schema }, (req) => netWorth(pool, req.userId, today()));
  api.post('/api/net-worth/items', { schema: NetWorth.add.schema }, async (req, reply) => {
    const item = read(req.body, reply);
    if (!item) return reply;
    await addItem(pool, req.userId, today(), item);
    return reply.code(201).send(await netWorth(pool, req.userId, today()));
  });
  api.put('/api/net-worth/items/:id', { schema: NetWorth.change.schema }, async (req, reply) => {
    const item = read(req.body, reply);
    if (!item) return reply;
    if (!isUuid(req.params.id) || !(await changeItem(pool, req.userId, today(), req.params.id, item)))
      return reply.code(404).send({ error: 'Not found' });
    return netWorth(pool, req.userId, today());
  });
  api.delete('/api/net-worth/items/:id', { schema: NetWorth.remove.schema }, async (req, reply) =>
    isUuid(req.params.id) && (await removeItem(pool, req.userId, req.params.id))
      ? { ok: true as const }
      : reply.code(404).send({ error: 'Not found' }),
  );
}
