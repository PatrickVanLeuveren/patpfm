import type { FastifyInstance } from 'fastify';
import { Trips, type ContractTypes } from '@patpfm/api-contract';
import { today } from '../dates.js';
import { pool, txAnswer } from '../db.js';
import { addTrip, changeTrip, readTrip, removeTrip, TripError, tripOf, tripsOf, tripSummary } from '../trips.js';
import { isUuid } from '../values.js';

/** Trips: their days, the tag their payments carry, and what a trip cost. */
export async function tripRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get('/api/trips', { schema: Trips.list.schema }, (req) => tripsOf(pool, req.userId, today()));
  api.get('/api/trips/:id', { schema: Trips.get.schema }, async (req, reply) => {
    const s = isUuid(req.params.id) ? await tripSummary(pool, req.userId, today(), req.params.id) : null;
    return s ?? reply.code(404).send({ error: 'Not found' });
  });
  api.post('/api/trips', { schema: Trips.add.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      try {
        const id = await addTrip(c, req.userId, readTrip(req.body));
        return reply.code(201).send((await tripOf(c, req.userId, today(), id))!);
      } catch (e) {
        if (e instanceof TripError) return reply.code(e.status).send({ error: e.message, field: e.field });
        throw e;
      }
    }),
  );
  api.put('/api/trips/:id', { schema: Trips.change.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      const { id } = req.params;
      try {
        if (!isUuid(id) || !(await changeTrip(c, req.userId, id, readTrip(req.body))))
          return reply.code(404).send({ error: 'Not found' });
        return reply.send((await tripOf(c, req.userId, today(), id))!);
      } catch (e) {
        if (e instanceof TripError) return reply.code(e.status).send({ error: e.message, field: e.field });
        throw e;
      }
    }),
  );
  api.delete('/api/trips/:id', { schema: Trips.remove.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) =>
      isUuid(req.params.id) && (await removeTrip(c, req.userId, req.params.id))
        ? reply.send({ ok: true as const })
        : reply.code(404).send({ error: 'Not found' }),
    ),
  );
}
