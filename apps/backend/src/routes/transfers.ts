import type { FastifyInstance } from 'fastify';
import { recompute } from '../recompute.js';
import { operateLink } from '../camunda/client.js';
import { processAgrees } from '../camunda/messages.js';
import { config } from '../config.js';
import { today as todayIs } from '../dates.js';
import { pool, tx } from '../db.js';
import { loadTransfers, TRANSFER_TOPICS, applyResult } from '../transfers.js';

export async function transferRoutes(api: FastifyInstance) {
  api.get('/api/transfers', async (req) => {
    const transfers = await loadTransfers(pool, req.userId);
    // What the process in Camunda concluded, and whether that matches: for administrators, when Camunda is set up.
    const camunda =
      req.role === 'administrator' && config.camunda.url
        ? {
            operateUrl: config.camunda.operateUrl,
            transfers: transfers.map((t) => ({
              ...t,
              processLink: operateLink(t.processInstanceKey),
              processAgrees: processAgrees(t.status, t.processOutcome),
            })),
          }
        : null;
    return {
      topics: TRANSFER_TOPICS,
      camunda: camunda && { operateUrl: camunda.operateUrl },
      transfers: camunda?.transfers ?? transfers,
    };
  });

  /**
   * Stand-in for the result topic. A record: requestId, status (ACCEPTED, EXECUTED, REJECTED, FAILED), eventId;
   * optional occurredAt, reasonCode, reasonText, bankReference. Safe to send any record again.
   */
  api.post('/api/feeds/transfer-results', async (req, reply) => {
    const recs = (req.body as { records?: unknown } | null)?.records;
    if (!Array.isArray(recs) || !recs.length || recs.length > 5000)
      return reply.code(400).send({ error: 'Send {"records": [...]} with 1 to 5000 records' });
    return tx(async (c) => {
      const today = todayIs();
      const out = {
        topic: TRANSFER_TOPICS.results,
        received: recs.length,
        applied: 0,
        duplicates: 0,
        ignored: 0,
        rejected: [] as { index: number; reason: string }[],
      };
      for (const [index, rec] of (recs as Record<string, unknown>[]).entries()) {
        const r = await applyResult(c, req.userId, rec, today);
        if (typeof r === 'object') out.rejected.push({ index, reason: r.reason });
        else if (r === 'applied') out.applied++;
        else if (r === 'duplicate') out.duplicates++;
        else out.ignored++;
      }
      const fts = out.applied
        ? await recompute(c, req.userId, today, { type: 'settings', detail: { transferResults: out.applied } })
        : null;
      return { ...out, freeToSpend: fts?.amount };
    });
  });

  const adminOnly = (req: { role: string }) => req.role === 'administrator';
  /** What is waiting to be published, and what was. Administrators only. */
  api.get('/api/outbox', async (req, reply) => {
    if (!adminOnly(req)) return reply.code(403).send({ error: 'Only an administrator can see the outgoing events' });
    return (
      await pool.query(
        `SELECT id, topic, user_id AS key, event_type AS "eventType", payload, created_at AS "createdAt", published_at AS "publishedAt" FROM outbox WHERE topic IS NOT NULL ORDER BY id DESC LIMIT 100`,
      )
    ).rows;
  });
  /**
   * Stand-in for the relay: hands out the unpublished events in order and marks them published.
   * The real relay does the same against Kafka, and marks a row only after the broker confirmed it.
   */
  api.post('/api/outbox/relay', async (req, reply) => {
    if (!adminOnly(req)) return reply.code(403).send({ error: 'Only an administrator can run the relay' });
    return tx(async (c) => {
      const rows = (
        await c.query(
          `SELECT id, topic, user_id AS key, event_type AS "eventType", payload FROM outbox WHERE published_at IS NULL AND topic IS NOT NULL ORDER BY id LIMIT 500 FOR UPDATE SKIP LOCKED`,
        )
      ).rows;
      await c.query(`UPDATE outbox SET published_at = now() WHERE id = ANY($1::bigint[])`, [rows.map((r) => r.id)]);
      return { published: rows.length, events: rows };
    });
  });
}
