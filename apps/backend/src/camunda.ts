/**
 * The app's actions as business processes in Camunda 8 (see docs/camunda.md).
 *
 * The app stays in charge: it decides, moves no money itself and keeps its own state machine.
 * Camunda follows. Three parts, all running only when CAMUNDA_URL is set:
 *
 * - deploy: the BPMN files in apps/backend/bpmn are deployed at start. Camunda makes a new version
 *   only when a file changed.
 * - relay: a second reader of the outbox, next to the Kafka relay. Each event that matters becomes
 *   one or more BPMN messages (`messagesFor`), published in outbox order with a `messageId` per
 *   message, so a repeat after a crash is refused by Camunda instead of counted twice. A row is
 *   marked with `camunda_at` when done; rows are never skipped because a transaction committed late.
 *   A message Camunda keeps refusing is parked and the relay goes on.
 * - worker: the processes report back through service tasks of job type `pfm.report`. The app takes
 *   those jobs (it calls out; Camunda needs no access to the app) and stores each in `process_trace`.
 *
 * If Camunda is down nothing in the app waits: events stay unmarked and are sent when it is back.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { config } from './config.js';
import { pool, tx, type Client } from './db.js';

export const PROCESS = { transfer: 'pfm-transfer-request', cover: 'pfm-bill-cover', scheduled: 'pfm-scheduled-payment' } as const;
export const JOB_TYPE = 'pfm.report';
/** How long Camunda keeps a message no process waits for yet; also the window in which a repeat is refused. */
export const MESSAGE_TTL_MS = 7 * 86_400_000;
/** The outbox events that become messages. Everything else is not a process (recalculations, nudges). */
export const PROCESS_EVENTS = ['transfer.requested', 'transfer.status_changed', 'bill_cover.checked', 'scheduled_payment.created', 'scheduled_payment.ended'];
const EVENT_LIST = PROCESS_EVENTS.map((e) => `'${e}'`).join(',');
/** Where the relay starts: set to the last outbox row the first time it runs, so old events are not sent. */
const FROM_KEY = 'camunda.outbox_from';
const STATUSES = new Set(['accepted', 'executed', 'rejected', 'failed', 'expired']);
/** The variable that names what a process is about. */
export const SUBJECT: Record<string, string> = { [PROCESS.transfer]: 'requestId', [PROCESS.cover]: 'coverId', [PROCESS.scheduled]: 'scheduledId' };

export interface Message { name: string; correlationKey: string; variables: Record<string, unknown> }

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Pure: the messages one outbox event becomes. Only ids, amounts, dates and statuses go to Camunda:
 * no account numbers, names or descriptions, because everything in a process variable can be read
 * in Operate and stays in its history.
 */
export function messagesFor(eventType: string, p: Record<string, unknown>): Message[] {
  if (!p || p.historical === true) return [];
  switch (eventType) {
    case 'transfer.requested': {
      const requestId = str(p.requestId);
      if (!requestId) return [];
      const out: Message[] = [{ name: 'transfer.requested', correlationKey: requestId, variables: {
        requestId, purpose: str(p.purpose), amount: num(p.amount), currency: str(p.currency), expiresOn: str(p.expiresOn), scheduled: !!p.scheduledPaymentId } }];
      // A date of a scheduled payment: its own process hears about it too, and follows this request.
      const scheduledId = str(p.scheduledPaymentId);
      if (scheduledId) out.push({ name: 'scheduled_payment.date_requested', correlationKey: scheduledId, variables: { requestId, dueOn: str(p.dueOn) } });
      return out;
    }
    case 'transfer.status_changed': {
      const requestId = str(p.requestId), status = str(p.status);
      if (!requestId || !status || !STATUSES.has(status)) return [];
      return [{ name: `transfer.${status}`, correlationKey: requestId, variables: { status, confirmedBy: str(p.confirmedBy), reasonCode: str(p.reasonCode) } }];
    }
    case 'bill_cover.checked': {
      const coverId = str(p.coverId);
      if (!coverId) return [];
      return [{ name: 'bill_cover.checked', correlationKey: coverId, variables: {
        coverId, outcome: str(p.outcome), reason: str(p.reason), requestId: str(p.requestId), amount: num(p.amount), short: num(p.short), dueDate: str(p.dueDate) } }];
    }
    case 'scheduled_payment.created': {
      const scheduledId = str(p.scheduledId);
      if (!scheduledId) return [];
      return [{ name: 'scheduled_payment.created', correlationKey: scheduledId, variables: {
        scheduledId, amount: num(p.amount), currency: str(p.currency), firstDate: str(p.firstDate), cadence: str(p.cadence), endDate: str(p.endDate), toOwnAccount: p.toOwnAccount === true } }];
    }
    case 'scheduled_payment.ended': {
      const scheduledId = str(p.scheduledId);
      if (!scheduledId) return [];
      return [{ name: 'scheduled_payment.ended', correlationKey: scheduledId, variables: { endStatus: str(p.status) } }];
    }
  }
  return [];
}

/**
 * Pure: whether what Camunda concluded about a transfer matches the app. Null while the process
 * has not reported yet. The app's state machine and the process's are built from the same events,
 * so a difference points at a lost or wrongly ordered event on one side.
 */
export function processAgrees(status: string, outcome: string | null): boolean | null {
  if (!outcome) return null;
  if (outcome === 'executed' || outcome === 'executed_late') return status === 'executed';
  if (outcome === 'not_carried_out') return ['rejected', 'failed', 'expired'].includes(status);
  return null;
}

// ---- The REST API of the orchestration cluster ----------------------------------------------------

export class CamundaError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
/** A refusal that will not change by trying again. Sign-in problems and overload are not that. */
export const isPermanent = (status: number) => status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);

let token: { value: string; until: number } | null = null;
async function authHeader(): Promise<Record<string, string>> {
  const k = config.camunda;
  if (k.clientId) {
    if (!token || token.until < Date.now() + 30_000) {
      const r = await fetch(k.tokenUrl, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15_000),
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: k.clientId, client_secret: k.clientSecret, audience: k.audience }),
      });
      if (!r.ok) throw new CamundaError(r.status, `Getting a token failed: ${r.status}`);
      const j = (await r.json()) as { access_token: string; expires_in?: number };
      token = { value: j.access_token, until: Date.now() + (j.expires_in ?? 300) * 1000 };
    }
    return { authorization: `Bearer ${token.value}` };
  }
  if (k.user) return { authorization: `Basic ${Buffer.from(`${k.user}:${k.password}`).toString('base64')}` };
  return {};
}

/** One call to the Camunda REST API (v2). Throws a CamundaError with the status and Camunda's own explanation. */
export async function camunda<T = Record<string, unknown>>(path: string, body?: unknown, timeoutMs = 15_000): Promise<T> {
  const headers = await authHeader();
  const init: RequestInit = { method: body === undefined ? 'GET' : 'POST', headers, signal: AbortSignal.timeout(timeoutMs) };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) { headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
  let r: Response;
  try { r = await fetch(config.camunda.url + path, init); } catch (e) { throw new CamundaError(0, `Camunda cannot be reached: ${(e as Error).message}`); }
  const text = await r.text();
  if (!r.ok) {
    if (r.status === 401) token = null;
    let detail = text;
    try { const j = JSON.parse(text); detail = j.detail ?? j.title ?? text; } catch { /* not JSON */ }
    throw new CamundaError(r.status, `${r.status} ${detail || r.statusText}`.slice(0, 500));
  }
  return (text ? JSON.parse(text) : {}) as T;
}

// ---- What the admin screen shows --------------------------------------------------------------------

const at = () => new Date().toISOString();
export const state = {
  deployed: null as null | { at: string; processes: { id: string; version: number }[] },
  deployError: null as string | null,
  relay: { at: null as string | null, sent: 0, error: null as string | null },
  worker: { at: null as string | null, reported: 0, error: null as string | null },
};

// ---- Deploying the processes --------------------------------------------------------------------------

export async function deploy() {
  const dir = config.camunda.bpmnDir;
  const files = (await readdir(dir)).filter((f) => f.endsWith('.bpmn')).sort();
  const form = new FormData();
  for (const f of files) form.append('resources', new Blob([await readFile(join(dir, f))], { type: 'application/xml' }), f);
  const r = await camunda<{ deployments: { processDefinition?: { processDefinitionId: string; processDefinitionVersion: number } }[] }>('/v2/deployments', form, 60_000);
  state.deployed = { at: at(), processes: r.deployments.flatMap((d) => (d.processDefinition ? [{ id: d.processDefinition.processDefinitionId, version: d.processDefinition.processDefinitionVersion }] : [])) };
  state.deployError = null;
  return state.deployed;
}

// ---- The relay ---------------------------------------------------------------------------------------

/** Attempts per outbox row that Camunda refused for good; after three the row is parked. */
const refusals = new Map<number, number>();
let relaying = false;

/** Sends the waiting events, oldest first. Stops at the first event Camunda could not take for now. */
export async function relayOnce(batch = 100): Promise<{ sent: number; parked: number; waiting: boolean }> {
  if (relaying) return { sent: 0, parked: 0, waiting: true };
  relaying = true;
  try {
    // The first time: start after what is in the outbox now. Old transfers would only start processes that never end.
    await pool.query(`INSERT INTO app_setting (key, value) SELECT $1, jsonb_build_object('id', coalesce(max(id), 0)) FROM outbox ON CONFLICT (key) DO NOTHING`, [FROM_KEY]);
    return await relayOnceUnlocked(batch);
  } finally {
    relaying = false;
  }
}

/**
 * No database lock is held while Camunda is called: one relay runs per process (`relaying`), and a
 * row sent twice is refused by Camunda through its messageId. Other code that touches outbox rows
 * (the emulated bank marks them published) never waits for Camunda.
 */
async function relayOnceUnlocked(batch: number) {
  const rows = (await pool.query(
    `SELECT id, event_type AS "eventType", payload FROM outbox
     WHERE camunda_at IS NULL AND event_type IN (${EVENT_LIST}) AND id > (SELECT (value->>'id')::bigint FROM app_setting WHERE key = $1)
     ORDER BY id LIMIT $2`, [FROM_KEY, batch])).rows as { id: number; eventType: string; payload: Record<string, unknown> }[];
  let sent = 0, parked = 0, waiting = false;
  for (const row of rows) {
    const messages = messagesFor(row.eventType, row.payload);
    let failed: CamundaError | null = null;
    for (const [i, m] of messages.entries()) {
      try {
        await camunda('/v2/messages/publication', { ...m, messageId: `outbox-${row.id}-${i}`, timeToLive: MESSAGE_TTL_MS });
        sent++;
      } catch (e) {
        const err = e instanceof CamundaError ? e : new CamundaError(0, String(e));
        if (err.status === 409) continue; // published before: this is the repeat after a crash
        failed = err;
        // A refusal for good is parked after three attempts; anything else waits for the next round.
        if (isPermanent(err.status) && (refusals.get(row.id) ?? 0) + 1 >= 3) {
          await pool.query(`INSERT INTO camunda_parked (outbox_id, message, error) VALUES ($1,$2,$3) ON CONFLICT (outbox_id) DO UPDATE SET error = EXCLUDED.error, parked_at = now()`,
            [row.id, m.name, err.message]);
          refusals.delete(row.id);
          parked++;
          failed = null;
          continue;
        }
        if (isPermanent(err.status)) refusals.set(row.id, (refusals.get(row.id) ?? 0) + 1);
        break;
      }
    }
    if (failed) { state.relay.error = failed.message; waiting = true; break; }
    await pool.query(`UPDATE outbox SET camunda_at = now() WHERE id = $1`, [row.id]);
  }
  state.relay.at = at();
  state.relay.sent += sent;
  if (!waiting) state.relay.error = null;
  return { sent, parked, waiting };
}

// ---- The worker: what the processes report back -------------------------------------------------------

interface Job {
  jobKey: string; processInstanceKey: string; processDefinitionId: string; elementId: string; retries: number;
  customHeaders: Record<string, string>; variables: Record<string, unknown>;
}
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const OWNER: Record<string, string> = { [PROCESS.transfer]: 'transfer_request', [PROCESS.cover]: 'bill_cover', [PROCESS.scheduled]: 'payment_commitment' };

/** Stores one report, once per job. Returns the outcome. */
export async function storeReport(c: Client, job: Job) {
  const outcome = job.customHeaders?.outcome ?? 'reported';
  const subject = job.variables?.[SUBJECT[job.processDefinitionId] ?? ''];
  const subjectId = isUuid(subject) ? subject : null;
  const table = OWNER[job.processDefinitionId];
  const userId = subjectId && table ? (await c.query(`SELECT user_id FROM ${table} WHERE id = $1`, [subjectId])).rows[0]?.user_id ?? null : null;
  await c.query(
    `INSERT INTO process_trace (job_key, process_instance_key, process_id, element_id, outcome, subject_id, user_id, variables)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (job_key) DO NOTHING`,
    [String(job.jobKey), String(job.processInstanceKey), job.processDefinitionId, job.elementId, outcome, subjectId, userId, JSON.stringify(job.variables ?? {})]);
  if (job.processDefinitionId === PROCESS.transfer && subjectId)
    await c.query(`UPDATE transfer_request SET process_instance_key = $2 WHERE id = $1`, [subjectId, String(job.processInstanceKey)]);
  return outcome;
}

/** Takes the waiting report jobs (waiting up to `requestTimeout` for one) and handles them. Returns how many. */
export async function workOnce(requestTimeout = 20_000): Promise<number> {
  const r = await camunda<{ jobs: Job[] }>('/v2/jobs/activation',
    { type: JOB_TYPE, worker: 'patpfm', timeout: 30_000, maxJobsToActivate: 20, requestTimeout }, requestTimeout + 10_000);
  for (const job of r.jobs) {
    try {
      await tx((c) => storeReport(c, job));
      await camunda(`/v2/jobs/${job.jobKey}/completion`, {});
      state.worker.reported++;
    } catch (e) {
      // Camunda tries again after the back-off; when the retries run out it raises an incident in Operate.
      await camunda(`/v2/jobs/${job.jobKey}/failure`, { retries: Math.max(0, job.retries - 1), errorMessage: String((e as Error).message ?? e).slice(0, 500), retryBackOff: 10_000 }).catch(() => undefined);
    }
  }
  state.worker.at = at();
  state.worker.error = null;
  return r.jobs.length;
}

// ---- Running it --------------------------------------------------------------------------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const REDEPLOY_MS = 10 * 60_000;
let started = false;

/** Starts deploying, relaying and taking jobs, each on its own and retrying with a growing pause. */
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
        state.deployError = (e as Error).message;
        log.warn(`Camunda: deploying failed, trying again: ${state.deployError}`);
        pause = Math.min(pause * 2, REDEPLOY_MS);
      }
      await sleep(pause);
    }
  })();
  void (async () => {
    for (let pause = config.camunda.relayMs; ; ) {
      try {
        const r = await relayOnce();
        pause = r.waiting ? Math.min(pause * 2, 60_000) : config.camunda.relayMs;
      } catch (e) {
        state.relay.error = (e as Error).message;
        pause = Math.min(pause * 2, 60_000);
      }
      await sleep(pause);
    }
  })();
  void (async () => {
    for (let pause = 1_000; ; ) {
      try {
        if (!(await workOnce())) await sleep(1_000);
        pause = 1_000;
      } catch (e) {
        state.worker.error = (e as Error).message;
        await sleep(pause);
        pause = Math.min(pause * 2, 60_000);
      }
    }
  })();
}

/** Where a process instance can be looked at. */
export const operateLink = (processInstanceKey: string | null) =>
  config.camunda.url && processInstanceKey ? `${config.camunda.operateUrl}/processes/${processInstanceKey}` : null;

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
      enabled: true, url: k.url, operateUrl: k.operateUrl, auth: k.clientId ? 'oauth' : k.user ? 'basic' : 'none',
      ...state, waiting: waiting.n, oldestWaiting: waiting.oldest, parked, recent,
    };
  });

  /** Sends what is waiting now, instead of at the next round. Administrators only. */
  api.post('/api/admin/camunda/relay', async (req, reply) => {
    if (req.role !== 'administrator') return reply.code(403).send({ error: 'Only an administrator can run the relay' });
    if (!config.camunda.url) return reply.code(409).send({ error: 'Camunda is not set up: set CAMUNDA_URL' });
    return relayOnce();
  });
}
