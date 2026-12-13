/**
 * The relay: a second reader of the outbox, next to the Kafka relay. Each event that matters becomes
 * one or more BPMN messages (see ./messages.ts), published in outbox order with a `messageId` per
 * message, so a repeat after a crash is refused by Camunda instead of counted twice. A row is marked
 * with `camunda_at` when done; rows are never skipped because a transaction committed late. A message
 * Camunda keeps refusing is parked and the relay goes on.
 */
import { config } from '../config.js';
import { pool } from '../db.js';
import { at, camunda, isPermanent, messageOf, state, statusOf } from './client.js';
import { type Message, MESSAGE_TTL_MS, messagesFor, PROCESS_EVENTS } from './messages.js';

export const EVENT_LIST = PROCESS_EVENTS.map((e) => `'${e}'`).join(',');
/** Where the relay starts: set to the last outbox row the first time it runs, so old events are not sent. */
export const FROM_KEY = 'camunda.outbox_from';
/** Set once the consent periods that were already running have been handed to Camunda. */
const CONSENTS_KEY = 'camunda.consents_seeded';

/** Attempts per outbox row that Camunda refused for good; after three the row is parked. */
const refusals = new Map<number, number>();
let relaying = false;

/** Sends the waiting events, oldest first. Stops at the first event Camunda could not take for now. */
export async function relayOnce(batch = 100): Promise<{ sent: number; parked: number; waiting: boolean }> {
  if (relaying) return { sent: 0, parked: 0, waiting: true };
  relaying = true;
  try {
    // The first time: start after what is in the outbox now. Old transfers would only start processes that never end.
    await pool.query(
      `INSERT INTO app_setting (key, value) SELECT $1, jsonb_build_object('id', coalesce(max(id), 0)) FROM outbox ON CONFLICT (key) DO NOTHING`,
      [FROM_KEY],
    );
    // Permissions to read an account at another bank run for months: the ones running now get their
    // process once, as if they had just started. Only for Camunda (published_at set: Kafka skips them).
    await pool.query(
      `WITH first AS (INSERT INTO app_setting (key, value) VALUES ($1, jsonb_build_object('at', now())) ON CONFLICT (key) DO NOTHING RETURNING 1)
       INSERT INTO outbox (user_id, topic, event_type, payload, published_at)
       SELECT a.user_id, 'pfm.events.v1', 'account.consent_period',
              jsonb_build_object('accountId', a.id, 'expiresAt', to_char(a.consent_expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'historical', false), now()
       FROM account a, first WHERE a.source = 'psd2' AND a.status = 'active' AND a.consent_expires_at > now()
       ORDER BY a.consent_expires_at`,
      [CONSENTS_KEY],
    );
    return await relayRows(batch);
  } finally {
    relaying = false;
  }
}

/**
 * No database lock is held while Camunda is called: one relay runs per process (`relaying`), and a
 * row sent twice is refused by Camunda through its messageId. Other code that touches outbox rows
 * (the emulated bank marks them published) never waits for Camunda.
 */
/**
 * One message to Camunda. Most are published: Camunda keeps them until the process gets to the point
 * where it waits for them (MESSAGE_TTL_MS). One that is only for a process waiting now is correlated:
 * Camunda keeps nothing and answers 404 when nothing waits, which is no error. False: nothing waited.
 */
async function deliver(m: Message, messageId: string): Promise<boolean> {
  const { onlyIfWaiting, ...message } = m;
  if (!onlyIfWaiting) {
    await camunda().publishMessage({ ...message, messageId, timeToLive: MESSAGE_TTL_MS });
    return true;
  }
  try {
    await camunda().correlateMessage(message);
    return true;
  } catch (e) {
    if (statusOf(e) === 404) return false;
    throw e;
  }
}

async function relayRows(batch: number) {
  const rows = (
    await pool.query(
      `SELECT id, event_type AS "eventType", payload FROM outbox
     WHERE camunda_at IS NULL AND event_type IN (${EVENT_LIST}) AND id > (SELECT (value->>'id')::bigint FROM app_setting WHERE key = $1)
     ORDER BY id LIMIT $2`,
      [FROM_KEY, batch],
    )
  ).rows as { id: number; eventType: string; payload: Record<string, unknown> }[];
  const settings = { escalateAfter: config.camunda.escalateAfter };
  let sent = 0,
    parked = 0,
    waiting = false;
  for (const row of rows) {
    let failed: string | null = null;
    for (const [i, m] of messagesFor(row.eventType, row.payload, settings).entries()) {
      try {
        if (await deliver(m, `outbox-${row.id}-${i}`)) sent++;
      } catch (e) {
        const status = statusOf(e);
        if (status === 409) continue; // published before: this is the repeat after a crash
        failed = messageOf(e);
        // A refusal for good is parked after three attempts; anything else waits for the next round.
        if (isPermanent(status) && (refusals.get(row.id) ?? 0) + 1 >= 3) {
          await pool.query(
            `INSERT INTO camunda_parked (outbox_id, message, error) VALUES ($1,$2,$3) ON CONFLICT (outbox_id) DO UPDATE SET error = EXCLUDED.error, parked_at = now()`,
            [row.id, m.name, failed],
          );
          refusals.delete(row.id);
          parked++;
          failed = null;
          continue;
        }
        if (isPermanent(status)) refusals.set(row.id, (refusals.get(row.id) ?? 0) + 1);
        break;
      }
    }
    if (failed) {
      state.relay.error = failed;
      waiting = true;
      break;
    }
    await pool.query(`UPDATE outbox SET camunda_at = now() WHERE id = $1`, [row.id]);
  }
  state.relay.at = at();
  state.relay.sent += sent;
  if (!waiting) state.relay.error = null;
  return { sent, parked, waiting };
}
