import type { FastifyInstance, FastifyReply } from 'fastify';
import { Shared, type ContractTypes } from '@patpfm/api-contract';
import { monthStart, today } from '../dates.js';
import { pool, txAnswer } from '../db.js';
import { t } from '../i18n.js';
import { accept, chooseAccounts, invite, ShareError, shares, sharedView, stop } from '../sharedview.js';
import { isUuid } from '../values.js';

/** Answers a problem the user can solve; anything else is an error as everywhere. */
const problem = (reply: FastifyReply, e: unknown) => {
  if (!(e instanceof ShareError)) throw e;
  return reply.code(e.status).send({ error: e.message, ...(e.field ? { field: e.field } : {}) });
};

/** The shared view: two users who show each other the accounts they choose. */
export async function sharedViewRoutes(base: FastifyInstance) {
  const api = base.withTypeProvider<ContractTypes>();
  api.get('/api/shared', { schema: Shared.list.schema }, (req) => shares(pool, req.userId));
  api.post('/api/shared', { schema: Shared.invite.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      try {
        await invite(c, req.userId, req.body.name, req.body.accountIds ?? []);
        return reply.code(201).send(await shares(c, req.userId));
      } catch (e) {
        return problem(reply, e);
      }
    }),
  );
  api.post('/api/shared/:id/accept', { schema: Shared.accept.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      try {
        return isUuid(req.params.id) && (await accept(c, req.userId, req.params.id, req.body.accountIds))
          ? reply.send(await shares(c, req.userId))
          : reply.code(404).send({ error: 'Not found' });
      } catch (e) {
        return problem(reply, e);
      }
    }),
  );
  api.put('/api/shared/:id/accounts', { schema: Shared.choose.schema }, async (req, reply) =>
    txAnswer(reply, async (c, reply) => {
      try {
        return isUuid(req.params.id) && (await chooseAccounts(c, req.userId, req.params.id, req.body.accountIds))
          ? reply.send(await shares(c, req.userId))
          : reply.code(404).send({ error: 'Not found' });
      } catch (e) {
        return problem(reply, e);
      }
    }),
  );
  api.delete('/api/shared/:id', { schema: Shared.stop.schema }, async (req, reply) =>
    isUuid(req.params.id) && (await stop(pool, req.userId, req.params.id))
      ? { ok: true as const }
      : reply.code(404).send({ error: 'Not found' }),
  );
  api.get('/api/shared/:id/view', { schema: Shared.view.schema }, async (req, reply) => {
    const month = req.query.month ?? monthStart(today());
    if (month !== monthStart(month) || month > today())
      return reply.code(400).send({ error: t('month is the first day of a month, not after today'), field: 'month' });
    const view = isUuid(req.params.id) ? await sharedView(pool, req.userId, req.params.id, month, today()) : null;
    return view ?? reply.code(404).send({ error: 'Not found' });
  });
}
