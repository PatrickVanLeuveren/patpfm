import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import {
  CONNECTION_COLUMNS,
  consentState,
  isMadeUp,
  madeUpTransactions,
  withConnection,
  CONSENT_DAYS,
} from '../connections.js';
import { today, dayIn, diffDays, addDays } from '../dates.js';
import { txAnswer, type Client } from '../db.js';
import { ingest } from '../ledger.js';
import { publish } from '../runlog.js';
import { isUuid } from '../values.js';

export async function connectionRoutes(api: FastifyInstance) {
  const find = async (c: Client, userId: string, id: string) =>
    isUuid(id)
      ? (
          await c.query(
            `SELECT id, external_ref AS ref, type, source, coalesce(brand_name, name) AS name, ${CONNECTION_COLUMNS}, created_at AS "createdAt" FROM account WHERE user_id = $1 AND id = $2 AND status = 'active' FOR UPDATE`,
            [userId, id],
          )
        ).rows[0]
      : undefined;
  const HERE = { error: 'Only an account at another bank is refreshed: an account held here is always up to date' };

  /** Asks the other bank for the latest balance and transactions of one account. */
  api.post('/api/accounts/:id/refresh', async (req, reply) => {
    const { id } = req.params as { id: string };
    return txAnswer(reply, async (c, reply) => {
      const a = await find(c, req.userId, id);
      if (!a) return reply.code(404).send({ error: 'Not found' });
      if (a.source !== 'psd2') return reply.code(400).send(HERE);
      if (consentState(a.consentExpiresAt, new Date()).state === 'expired')
        return reply.code(409).send({ error: 'The permission to read this account has ended. Renew it first.' });
      await publish(c, req.userId, 'account.refresh_requested', {
        accountId: a.id,
        accountRef: a.ref,
        bank: a.name,
        since: a.refreshedAt ? new Date(a.refreshedAt).toISOString() : null,
      });
      const emulated = isMadeUp(a.ref);
      let received = 0;
      if (emulated) {
        const day = today();
        const since = dayIn(new Date(a.refreshedAt ?? a.createdAt));
        const res = await ingest(
          c,
          req.userId,
          madeUpTransactions(a.ref, a.type, diffDays(day, since) > 30 ? addDays(day, -30) : since, day),
          { source: 'psd2' },
        );
        received = res.inserted;
        if (received)
          await recompute(c, req.userId, day, { type: 'transaction', detail: { batch: received, account: a.id } });
      }
      const row = (
        await c.query(
          `UPDATE account SET refreshed_at = now(), updated_at = now() WHERE id = $1 RETURNING source, external_ref AS ref, ${CONNECTION_COLUMNS}`,
          [a.id],
        )
      ).rows[0];
      return { transactions: received, ...withConnection(row).connection };
    });
  });

  /** Gives the permission again, for 180 days. With a real bank this is where the user is sent to that bank to approve. */
  api.post('/api/accounts/:id/consent', async (req, reply) => {
    const { id } = req.params as { id: string };
    return txAnswer(reply, async (c, reply) => {
      const a = await find(c, req.userId, id);
      if (!a) return reply.code(404).send({ error: 'Not found' });
      if (a.source !== 'psd2') return reply.code(400).send(HERE);
      const row = (
        await c.query(
          `UPDATE account SET consent_expires_at = now() + make_interval(days => $2), updated_at = now() WHERE id = $1 RETURNING source, external_ref AS ref, ${CONNECTION_COLUMNS}`,
          [a.id, CONSENT_DAYS],
        )
      ).rows[0];
      await publish(c, req.userId, 'account.consent_renewed', {
        accountId: a.id,
        accountRef: a.ref,
        bank: a.name,
        expiresAt: new Date(row.consentExpiresAt).toISOString(),
      });
      return withConnection(row).connection;
    });
  });
}
