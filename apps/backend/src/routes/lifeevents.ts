import { LifeEvents, type ContractTypes } from '@patpfm/api-contract';
import type { FastifyInstance } from 'fastify';
import { addDays, today } from '../dates.js';
import { pool } from '../db.js';
import { lifeEvents } from '../lifeevents.js';
import { isUuid } from '../values.js';

/** Life events: what the user says happened, and the app's questions about what it saw. */
export function lifeEventRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get('/api/life-events', { schema: LifeEvents.list.schema }, async (req) => ({
    events: await lifeEvents(pool, req.userId),
  }));

  api.post('/api/life-events', { schema: LifeEvents.create.schema }, async (req, reply) => {
    const { kind, on } = req.body;
    const t = today();
    if (on > t || on < addDays(t, -5 * 366))
      return reply
        .code(400)
        .send({ error: 'Fill in the day it happened, at most five years ago and not in the future', field: 'on' });
    const id = (
      await pool.query(
        `INSERT INTO life_event (user_id, kind, happened_on, source, state) VALUES ($1, $2, $3, 'told', 'confirmed')
         ON CONFLICT (user_id, kind, happened_on) DO UPDATE SET state = 'confirmed', updated_at = now()
         RETURNING id`,
        [req.userId, kind, on],
      )
    ).rows[0].id as string;
    return reply.code(201).send({ id });
  });

  api.patch('/api/life-events/:id', { schema: LifeEvents.answer.schema }, async (req, reply) => {
    const { id } = req.params;
    if (!isUuid(id)) return reply.code(404).send({ error: 'Not found' });
    const r = await pool.query(`UPDATE life_event SET state = $3, updated_at = now() WHERE user_id = $1 AND id = $2`, [
      req.userId,
      id,
      req.body.state,
    ]);
    return r.rowCount ? { ok: true as const } : reply.code(404).send({ error: 'Not found' });
  });
}
