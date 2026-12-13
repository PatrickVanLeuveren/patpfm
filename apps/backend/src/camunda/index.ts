/**
 * The app's actions as business processes in Camunda 8 (see docs/camunda.md).
 *
 * The app stays in charge of money: it decides, keeps its own state machine and goes on as normal
 * when Camunda is away. Camunda follows (transfers, bill cover, scheduled payments) and decides
 * *when* to remind or escalate (permission to read an account, a transfer the bank does not carry
 * out). Everything runs only when CAMUNDA_URL is set:
 *
 * - deploy.ts   the BPMN models and Tasklist forms in apps/backend/bpmn, at start and every ten minutes
 * - relay.ts    outbox events → BPMN messages (messages.ts says which)
 * - workers/    report.ts (pfm.report) stores how a process ended; nudge.ts (pfm.nudge) sends a reminder
 * - client.ts   the official Camunda SDK client, built from the CAMUNDA_* settings
 */
import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { pool } from '../db.js';
import { camunda, messageOf, operateLink, state } from './client.js';
import { deploy } from './deploy.js';
import { EVENT_LIST, FROM_KEY, relayOnce } from './relay.js';
import { startWorkers } from './workers/index.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const REDEPLOY_MS = 10 * 60_000;
let started = false;

/** Starts deploying, relaying and the workers, each on its own and retrying with a growing pause. */
export function startCamunda(log: { info: (m: string) => void; warn: (m: string) => void }) {
  if (!config.camunda.url || started) return;
  started = true;
  log.info(`Camunda: following processes at ${config.camunda.url}`);
  // Deployed at start and again every ten minutes: a Camunda that was installed afresh gets the
  // processes back by itself. Unchanged files make no new version, so repeating costs nothing.
  void (async () => {
    let shown = '';
    for (let pause = 5_000; ; ) {
      try {
        const d = await deploy();
        const versions = d.processes.map((p) => `${p.id} v${p.version}`).join(', ');
        if (versions !== shown) log.info(`Camunda: deployed ${versions}`);
        shown = versions;
        pause = REDEPLOY_MS;
      } catch (e) {
        state.deployError = messageOf(e);
        log.warn(`Camunda: deploying failed, trying again: ${state.deployError}`);
        pause = Math.min(pause * 2, REDEPLOY_MS);
      }
      await sleep(pause);
    }
  })();
  void (async () => {
    // A message that starts a process starts nothing when it arrives before that process is
    // deployed, so the relay waits for the first deployment. The events wait safely in the outbox.
    while (!state.deployed) await sleep(1_000);
    for (let pause = config.camunda.relayMs; ; ) {
      try {
        const r = await relayOnce();
        pause = r.waiting ? Math.min(pause * 2, 60_000) : config.camunda.relayMs;
      } catch (e) {
        state.relay.error = messageOf(e);
        pause = Math.min(pause * 2, 60_000);
      }
      await sleep(pause);
    }
  })();
  // The SDK's workers poll on their own and back off while Camunda cannot be reached.
  startWorkers();
}

/** Tasks waiting for an administrator in Tasklist; null when Camunda cannot be asked now. */
async function openTasks(): Promise<number | null> {
  try {
    const r = await camunda().searchUserTasks({ filter: { state: 'CREATED' }, page: { limit: 1 } }, { consistency: { waitUpToMs: 0 } });
    return Number((r as { page?: { totalItems?: number } }).page?.totalItems ?? 0);
  } catch {
    return null;
  }
}

export async function camundaRoutes(api: FastifyInstance) {
  /** How the connection with Camunda is doing. Administrators only. */
  api.get('/api/admin/camunda', async (req, reply) => {
    if (req.role !== 'administrator') return reply.code(403).send({ error: 'Only an administrator can see the connection with Camunda' });
    const k = config.camunda;
    if (!k.url) return { enabled: false };
    const waiting = (await pool.query(
      `SELECT count(*)::int AS n, min(created_at) AS oldest FROM outbox
       WHERE camunda_at IS NULL AND event_type IN (${EVENT_LIST}) AND id > coalesce((SELECT (value->>'id')::bigint FROM app_setting WHERE key = $1), 0)`, [FROM_KEY])).rows[0];
    const parked = (await pool.query(
      `SELECT p.outbox_id AS "outboxId", p.message, p.error, p.parked_at AS "parkedAt", o.event_type AS "eventType" FROM camunda_parked p LEFT JOIN outbox o ON o.id = p.outbox_id ORDER BY p.parked_at DESC LIMIT 20`)).rows;
    const recent = (await pool.query(
      `SELECT process_id AS "processId", process_instance_key AS "instanceKey", element_id AS "elementId", outcome, subject_id AS "subjectId", reported_at AS "reportedAt"
       FROM process_trace ORDER BY reported_at DESC LIMIT 20`)).rows.map((r) => ({ ...r, link: operateLink(r.instanceKey) }));
    return {
      enabled: true, url: k.url, operateUrl: k.operateUrl, tasklistUrl: k.tasklistUrl, auth: k.clientId ? 'oauth' : k.user ? 'basic' : 'none',
      escalateAfter: k.escalateAfter, ...state, openTasks: await openTasks(), waiting: waiting.n, oldestWaiting: waiting.oldest, parked, recent,
    };
  });

  /** Sends what is waiting now, instead of at the next round. Administrators only. */
  api.post('/api/admin/camunda/relay', async (req, reply) => {
    if (req.role !== 'administrator') return reply.code(403).send({ error: 'Only an administrator can run the relay' });
    if (!config.camunda.url) return reply.code(409).send({ error: 'Camunda is not set up: set CAMUNDA_URL' });
    return relayOnce();
  });
}
