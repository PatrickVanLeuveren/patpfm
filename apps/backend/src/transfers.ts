/**
 * Transfer requests. The app never moves money itself: it publishes a request on a topic and learns
 * the outcome from a result topic. Three things make that reliable:
 *
 * 1. Transactional outbox: the request row and the event to publish are written in one database
 *    transaction, so a request can never exist without its event or the other way round. A relay
 *    publishes outbox rows in order, at least once.
 * 2. Idempotency on both sides: the request id is the idempotency key for the bank; every result event
 *    has its own id and is applied once, and a state machine ignores late or repeated events.
 * 3. Never trusting silence: the booking in the transaction stream is a second, independent
 *    confirmation, and a request without any outcome expires and is reported to the user.
 */
import type { FastifyInstance } from 'fastify';
import { recompute } from './budget.js';
import { addDays, today as todayIs, type Day } from './dates.js';
import { pool, tx, type Client } from './db.js';
import { ensureDefaultRules, evaluateRules, saveRule, type RuleInput } from './nudges.js';
import { publish } from './runlog.js';
import { config } from './config.js';
import { operateLink } from './camunda/client.js';
import { processAgrees } from './camunda/messages.js';
import { closePaydayByTransfer } from './setaside.js';

export const TRANSFER_TOPICS = { requests: 'pfm.transfer-requests.v1', results: 'pfm.transfer-results.v1' };
/** Days a request may stay without a final outcome before it is given up on. */
export const EXPIRES_AFTER_DAYS = 3;

export type TransferStatus = 'requested' | 'accepted' | 'executed' | 'rejected' | 'failed' | 'expired';
const RESULT_STATUS: Record<string, TransferStatus> = { ACCEPTED: 'accepted', EXECUTED: 'executed', REJECTED: 'rejected', FAILED: 'failed' };
const FINAL = new Set<TransferStatus>(['executed', 'rejected', 'failed', 'expired']);

/**
 * Pure: the status after an incoming outcome, or null when the outcome changes nothing.
 * Events may arrive late, twice or out of order. "Executed" always wins, because money that moved
 * cannot be undone by an older or contradicting message; any other final status stays as it is.
 */
export function nextStatus(current: TransferStatus, incoming: TransferStatus): TransferStatus | null {
  if (incoming === current) return null;
  if (incoming === 'executed') return 'executed';
  if (FINAL.has(current)) return null;
  if (incoming === 'requested') return null;
  return incoming; // requested → accepted | rejected | failed | expired, accepted → rejected | failed | expired
}

const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

/** Where the money comes from and goes to: the account the income arrives on, and the first savings account. */
export async function transferAccounts(c: Pick<Client, 'query'>, userId: string) {
  const rows = (await c.query(
    `SELECT id, external_ref AS ref, name, type, in_free_to_spend AS spend, is_main_income AS main FROM account WHERE user_id = $1 AND status = 'active' ORDER BY is_main_income DESC, created_at`, [userId])).rows;
  const from = rows.find((a) => a.spend);
  const to = rows.find((a) => a.type === 'savings' && a.id !== from?.id) ?? rows.find((a) => !a.spend && a.id !== from?.id);
  return { from, to };
}

/** Records the request and its event in one transaction. One open request per payday. */
export async function requestTransfer(c: Client, userId: string, o: { purpose: string; paydayId: string | null; amount: number; description: string; fromId?: string; toId?: string }, today: Day) {
  let { from, to } = await transferAccounts(c, userId);
  if (o.fromId || o.toId) {
    // The caller says which accounts: a bill that is covered from an account the user chose.
    const own = (await c.query(`SELECT id, external_ref AS ref, name FROM account WHERE user_id = $1 AND status = 'active' AND id = ANY($2)`, [userId, [o.fromId, o.toId]])).rows;
    from = own.find((a) => a.id === o.fromId); to = own.find((a) => a.id === o.toId);
    if (!from || !to || from.id === to.id) return { error: 'Choose two of your own accounts' };
  }
  if (!from || !to) return { error: 'Add a savings account under Admin first: that is where the money goes' };
  if (!(o.amount > 0)) return { error: 'There is nothing to move' };
  const busy = (await c.query(`SELECT 1 FROM transfer_request WHERE payday_id = $1 AND status IN ('requested','accepted','executed')`, [o.paydayId])).rowCount;
  if (busy) return { error: 'A transfer for this payday is already under way' };
  const currency = (await c.query(`SELECT base_currency FROM app_user WHERE id = $1`, [userId])).rows[0].base_currency as string;
  const expires = addDays(today, EXPIRES_AFTER_DAYS);
  const id = (await c.query(
    `INSERT INTO transfer_request (user_id, purpose, payday_id, from_account_id, to_account_id, amount, currency, description, expires_on)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [userId, o.purpose, o.paydayId, from.id, to.id, o.amount, currency, o.description, expires])).rows[0].id as string;
  // The event the relay publishes. requestId is the idempotency key: the same request published twice must move money once.
  const event = { requestId: id, userId, purpose: o.purpose, fromAccountRef: from.ref, toAccountRef: to.ref, amount: o.amount, currency, description: o.description, requestedAt: new Date().toISOString(), expiresOn: expires };
  await c.query(`INSERT INTO outbox (user_id, topic, event_type, payload) VALUES ($1,$2,'transfer.requested',$3)`, [userId, TRANSFER_TOPICS.requests, JSON.stringify(event)]);
  return { id };
}

export const TRANSFER_FAILED_RULE: RuleInput = {
  name: "Transfer didn't go through", trigger: { type: 'event', event: 'transfer_failed' }, condition: null, firingMode: 'level', cooldownDays: 0,
  message: { title: "Your transfer of {{amount}} didn't go through ⚠️", body: '{{reason}} Nothing was moved. Try again, or make the transfer yourself.' },
};

export const TRANSFER_DELAYED_RULE: RuleInput = {
  name: 'Transfer takes longer than usual', trigger: { type: 'event', event: 'transfer_delayed' }, condition: null, firingMode: 'level', cooldownDays: 0,
  message: { title: 'Your transfer of {{amount}} takes longer than usual ⏳', body: "The bank has not carried it out yet and we are looking into it. You don't need to do anything: you'll hear from us when it goes through or doesn't." },
};

/**
 * Tells the user a transfer takes longer than usual. Asked for by the Camunda process when an
 * administrator chose so in Tasklist (worker pfm.nudge); only while the bank has not answered.
 */
export async function tellTransferDelayed(c: Client, requestId: string): Promise<{ nudged: boolean; why: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return { nudged: false, why: 'no such transfer' };
  const r = (await c.query(`SELECT user_id AS "userId", status, amount::float8 AS amount FROM transfer_request WHERE id = $1`, [requestId])).rows[0];
  if (!r) return { nudged: false, why: 'no such transfer' };
  if (r.status !== 'requested' && r.status !== 'accepted') return { nudged: false, why: `the bank answered meanwhile (${r.status})` };
  const has = (await c.query(`SELECT 1 FROM nudge_rule r JOIN nudge_rule_version v ON v.rule_id = r.id WHERE r.owner_user_id = $1 AND v.trigger_event = 'transfer_delayed' LIMIT 1`, [r.userId])).rowCount;
  if (!has) { await ensureDefaultRules(c, r.userId); await saveRule(c, r.userId, null, TRANSFER_DELAYED_RULE); }
  const day = todayIs();
  const sent = await evaluateRules(c, r.userId, day, 'transfer_delayed', [{ id: requestId, name: 'Transfer', amount: r.amount, date: day, key: 'delayed', vars: { amount: eur.format(r.amount / 100) } }]);
  return { nudged: sent > 0, why: sent ? 'sent' : 'sent before, or the rule is off or muted' };
}

/** Moves a request to a new status and does what follows from it. Returns false when nothing changed. */
async function moveTo(c: Client, userId: string, requestId: string, incoming: TransferStatus, today: Day, o: { reason?: string | null; reasonCode?: string | null; by: string; bankReference?: string | null }) {
  const r = (await c.query(`SELECT status, payday_id, purpose, amount::float8 AS amount, commitment_id FROM transfer_request WHERE id = $1 AND user_id = $2 FOR UPDATE`, [requestId, userId])).rows[0];
  if (!r) return false;
  const next = nextStatus(r.status, incoming);
  if (!next) return false;
  await c.query(`UPDATE transfer_request SET status = $2, status_reason = $3, confirmed_by = $4, bank_reference = coalesce($5, bank_reference), updated_at = now() WHERE id = $1`,
    [requestId, next, o.reason ?? null, o.by, o.bankReference ?? null]);
  // Every change of status is an event too, written in the same transaction: the processes in Camunda follow these.
  await publish(c, userId, 'transfer.status_changed', { requestId, status: next, previous: r.status, confirmedBy: o.by, reasonCode: o.reasonCode ?? null });
  if (next === 'executed' && r.payday_id) await closePaydayByTransfer(c, userId, r.payday_id, today);
  if (next === 'executed' && r.commitment_id) await (await import('./scheduled.js')).scheduledOutcome(c, userId, requestId, today, 'done');
  if (next === 'rejected' || next === 'failed' || next === 'expired') {
    // A measure's "move it" that did not happen can be offered again.
    await c.query(`DELETE FROM measure_action WHERE transfer_id = $1`, [requestId]);
    // A scheduled payment moves on to its next date at once, so the outlook stops counting this one.
    if (r.commitment_id) {
      const s = await import('./scheduled.js');
      await s.skipScheduledDate(c, requestId);
      await s.scheduledOutcome(c, userId, requestId, today, 'failed', o.reason?.trim() || (next === 'expired' ? `The bank did not answer within ${EXPIRES_AFTER_DAYS} days.` : 'The bank refused it.'));
      return true;
    }
    // A bill that was to be covered is open again; that message says more than the general one.
    if (r.purpose === 'bill_cover') { await (await import('./cover.js')).coverFailed(c, userId, requestId, today); return true; }
    const has = (await c.query(`SELECT 1 FROM nudge_rule r JOIN nudge_rule_version v ON v.rule_id = r.id WHERE r.owner_user_id = $1 AND v.trigger_event = 'transfer_failed' LIMIT 1`, [userId])).rowCount;
    if (!has) { await ensureDefaultRules(c, userId); await saveRule(c, userId, null, TRANSFER_FAILED_RULE); }
    const reason = o.reason?.trim() || (next === 'expired' ? `The bank did not answer within ${EXPIRES_AFTER_DAYS} days.` : next === 'rejected' ? 'The bank refused it.' : 'Something went wrong at the bank.');
    await evaluateRules(c, userId, today, 'transfer_failed', [{ id: requestId, name: 'Transfer', amount: r.amount, date: today, key: next, vars: { amount: eur.format(r.amount / 100), reason: /[.!?]$/.test(reason) ? reason : reason + '.', outcome: next } }]);
  }
  return true;
}

/** The booking was seen in the transactions: the strongest proof there is, also when the result event got lost. */
export async function confirmByBooking(c: Client, userId: string, paydayId: string, today: Day) {
  const open = (await c.query(`SELECT id FROM transfer_request WHERE user_id = $1 AND payday_id = $2 AND status <> 'executed' ORDER BY created_at DESC LIMIT 1`, [userId, paydayId])).rows[0];
  if (open) await moveTo(c, userId, open.id, 'executed', today, { by: 'booking' });
}

/** Gives up on requests that never got a final outcome. Runs when the day changes. */
export async function expireTransfers(c: Client, userId: string, today: Day): Promise<number> {
  const due = (await c.query(`SELECT id FROM transfer_request WHERE user_id = $1 AND status IN ('requested','accepted') AND expires_on < $2`, [userId, today])).rows;
  for (const r of due) await moveTo(c, userId, r.id, 'expired', today, { by: 'timeout' });
  return due.length;
}

const REQUEST_COLS = `r.id, r.purpose, r.amount::float8 AS amount, r.currency, r.status, r.status_reason AS reason, r.confirmed_by AS "confirmedBy", r.description, r.created_at AS "requestedAt",
  r.updated_at AS "updatedAt", r.expires_on AS "expiresOn", r.payday_id AS "paydayId", f.name AS "fromAccount", coalesce(t.name, r.creditor_name) AS "toAccount",
  r.creditor_ref AS "toRef", (r.to_account_id IS NULL) AS "toSomeoneElse", r.name_check AS "nameCheck", r.bank_reference AS "bankReference", r.commitment_id AS "scheduledId", r.due_on AS "dueOn",
  (SELECT o.published_at FROM outbox o WHERE o.topic = '${TRANSFER_TOPICS.requests}' AND o.payload->>'requestId' = r.id::text LIMIT 1) AS "publishedAt",
  r.process_instance_key AS "processInstanceKey",
  (SELECT p.outcome FROM process_trace p WHERE p.process_id = 'pfm-transfer-request' AND p.subject_id = r.id ORDER BY p.reported_at DESC LIMIT 1) AS "processOutcome"`;
export const loadTransfers = async (c: Pick<Client, 'query'>, userId: string, paydayId?: string) =>
  (await c.query(
    `SELECT ${REQUEST_COLS} FROM transfer_request r JOIN account f ON f.id = r.from_account_id LEFT JOIN account t ON t.id = r.to_account_id
     WHERE r.user_id = $1 ${paydayId ? 'AND r.payday_id = $2' : ''} ORDER BY r.created_at DESC LIMIT 50`, paydayId ? [userId, paydayId] : [userId])).rows;

/** One outcome from the result topic, applied once. Shared by the feed and the emulated payment service. */
export async function applyResult(c: Client, userId: string, rec: Record<string, unknown>, today: Day): Promise<'applied' | 'duplicate' | 'ignored' | { reason: string }> {
  const status = RESULT_STATUS[String(rec?.status ?? '').toUpperCase()];
  if (!rec || !isUuid(rec.requestId) || !status || typeof rec.eventId !== 'string' || !rec.eventId.trim() || rec.eventId.length > 100)
    return { reason: 'needs requestId, eventId and status (ACCEPTED, EXECUTED, REJECTED or FAILED)' };
  const known = (await c.query(`SELECT 1 FROM transfer_request WHERE id = $1 AND user_id = $2`, [rec.requestId, userId])).rowCount;
  if (!known) return { reason: 'unknown requestId' };
  // Every event is kept, once: the log shows what the bank said and when, whatever was done with it.
  const fresh = (await c.query(
    `INSERT INTO transfer_event (request_id, event_id, status, reason_code, reason_text, occurred_at, payload) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (request_id, event_id) DO NOTHING`,
    [rec.requestId, rec.eventId.trim(), status, rec.reasonCode ?? null, rec.reasonText ?? null, typeof rec.occurredAt === 'string' && !Number.isNaN(Date.parse(rec.occurredAt)) ? rec.occurredAt : new Date().toISOString(), JSON.stringify(rec)])).rowCount;
  if (!fresh) return 'duplicate';
  const reason = typeof rec.reasonText === 'string' ? rec.reasonText.slice(0, 200) : typeof rec.reasonCode === 'string' ? `Reason: ${rec.reasonCode.slice(0, 60)}` : null;
  return (await moveTo(c, userId, rec.requestId, status, today, { reason, reasonCode: typeof rec.reasonCode === 'string' ? rec.reasonCode.slice(0, 60) : null, by: 'result event', bankReference: typeof rec.bankReference === 'string' ? rec.bankReference.slice(0, 100) : null })) ? 'applied' : 'ignored';
}

export async function transferRoutes(api: FastifyInstance) {
  api.get('/api/transfers', async (req) => {
    const transfers = await loadTransfers(pool, req.userId);
    // What the process in Camunda concluded, and whether that matches: for administrators, when Camunda is set up.
    const camunda = req.role === 'administrator' && config.camunda.url
      ? { operateUrl: config.camunda.operateUrl, transfers: transfers.map((t) => ({ ...t, processLink: operateLink(t.processInstanceKey), processAgrees: processAgrees(t.status, t.processOutcome) })) }
      : null;
    return { topics: TRANSFER_TOPICS, camunda: camunda && { operateUrl: camunda.operateUrl }, transfers: camunda?.transfers ?? transfers };
  });

  /**
   * Stand-in for the result topic. A record: requestId, status (ACCEPTED, EXECUTED, REJECTED, FAILED), eventId;
   * optional occurredAt, reasonCode, reasonText, bankReference. Safe to send any record again.
   */
  api.post('/api/feeds/transfer-results', async (req, reply) => {
    const recs = (req.body as { records?: unknown } | null)?.records;
    if (!Array.isArray(recs) || !recs.length || recs.length > 5000) return reply.code(400).send({ error: 'Send {"records": [...]} with 1 to 5000 records' });
    return tx(async (c) => {
      const today = todayIs();
      const out = { topic: TRANSFER_TOPICS.results, received: recs.length, applied: 0, duplicates: 0, ignored: 0, rejected: [] as { index: number; reason: string }[] };
      for (const [index, rec] of (recs as Record<string, unknown>[]).entries()) {
        const r = await applyResult(c, req.userId, rec, today);
        if (typeof r === 'object') out.rejected.push({ index, reason: r.reason });
        else if (r === 'applied') out.applied++;
        else if (r === 'duplicate') out.duplicates++;
        else out.ignored++;
      }
      const fts = out.applied ? await recompute(c, req.userId, today, { type: 'settings', detail: { transferResults: out.applied } }) : null;
      return { ...out, freeToSpend: fts?.amount };
    });
  });

  const adminOnly = (req: { role: string }) => req.role === 'administrator';
  /** What is waiting to be published, and what was. Administrators only. */
  api.get('/api/outbox', async (req, reply) => {
    if (!adminOnly(req)) return reply.code(403).send({ error: 'Only an administrator can see the outgoing events' });
    return (await pool.query(`SELECT id, topic, user_id AS key, event_type AS "eventType", payload, created_at AS "createdAt", published_at AS "publishedAt" FROM outbox WHERE topic IS NOT NULL ORDER BY id DESC LIMIT 100`)).rows;
  });
  /**
   * Stand-in for the relay: hands out the unpublished events in order and marks them published.
   * The real relay does the same against Kafka, and marks a row only after the broker confirmed it.
   */
  api.post('/api/outbox/relay', async (req, reply) => {
    if (!adminOnly(req)) return reply.code(403).send({ error: 'Only an administrator can run the relay' });
    return tx(async (c) => {
      const rows = (await c.query(`SELECT id, topic, user_id AS key, event_type AS "eventType", payload FROM outbox WHERE published_at IS NULL AND topic IS NOT NULL ORDER BY id LIMIT 500 FOR UPDATE SKIP LOCKED`)).rows;
      await c.query(`UPDATE outbox SET published_at = now() WHERE id = ANY($1::bigint[])`, [rows.map((r) => r.id)]);
      return { published: rows.length, events: rows };
    });
  });
}
