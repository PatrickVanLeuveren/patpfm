import type { FastifyInstance } from 'fastify';
import { operateLink, state } from '../camunda/client.js';
import { openTasks } from '../camunda/index.js';
import { EVENT_LIST, FROM_KEY, relayOnce } from '../camunda/relay.js';
import { config } from '../config.js';
import { pool } from '../db.js';

export async function camundaRoutes(api: FastifyInstance) {
  /** How the connection with Camunda is doing. Administrators only. */
  api.get('/api/admin/camunda', async (req, reply) => {
    if (req.role !== 'administrator')
      return reply.code(403).send({ error: 'Only an administrator can see the connection with Camunda' });
    const k = config.camunda;
    if (!k.url) return { enabled: false };
    const waiting = (
      await pool.query(
        `SELECT count(*)::int AS n, min(created_at) AS oldest FROM outbox
       WHERE camunda_at IS NULL AND event_type IN (${EVENT_LIST}) AND id > coalesce((SELECT (value->>'id')::bigint FROM app_setting WHERE key = $1), 0)`,
        [FROM_KEY],
      )
    ).rows[0];
    const parked = (
      await pool.query(
        `SELECT p.outbox_id AS "outboxId", p.message, p.error, p.parked_at AS "parkedAt", o.event_type AS "eventType" FROM camunda_parked p LEFT JOIN outbox o ON o.id = p.outbox_id ORDER BY p.parked_at DESC LIMIT 20`,
      )
    ).rows;
    const recent = (
      await pool.query(
        `SELECT process_id AS "processId", process_instance_key AS "instanceKey", element_id AS "elementId", outcome, subject_id AS "subjectId", reported_at AS "reportedAt"
       FROM process_trace ORDER BY reported_at DESC LIMIT 20`,
      )
    ).rows.map((r) => ({ ...r, link: operateLink(r.instanceKey) }));
    return {
      enabled: true,
      url: k.url,
      operateUrl: k.operateUrl,
      tasklistUrl: k.tasklistUrl,
      auth: k.clientId ? 'oauth' : k.user ? 'basic' : 'none',
      escalateAfter: k.escalateAfter,
      ...state,
      openTasks: await openTasks(),
      waiting: waiting.n,
      oldestWaiting: waiting.oldest,
      parked,
      recent,
    };
  });

  /** Sends what is waiting now, instead of at the next round. Administrators only. */
  api.post('/api/admin/camunda/relay', async (req, reply) => {
    if (req.role !== 'administrator') return reply.code(403).send({ error: 'Only an administrator can run the relay' });
    if (!config.camunda.url) return reply.code(409).send({ error: 'Camunda is not set up: set CAMUNDA_URL' });
    return relayOnce();
  });
}
