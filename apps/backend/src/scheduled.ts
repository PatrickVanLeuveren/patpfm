/**
 * Scheduled payments: a payment or transfer for a later date, once or repeating (a standing order).
 *
 * A scheduled payment is a payment order (payment_commitment, kind payment_order) with origin
 * `app`, next to the ones the bank announces. That is what makes it count everywhere at once: the
 * outlook, Coming up and free to spend already take open payment orders into account (see
 * commitments.ts). What this file adds:
 *
 * - reading the schedule from the screen: first date, how often, until when;
 * - the daily run: on each date the app writes a transfer request for it, exactly like a payment
 *   made now, and follows the outcome. One request per date at most (a unique index), so a run
 *   that happens twice asks once;
 * - after the outcome: the booking settles the date and the order moves on to its next date. A date
 *   the bank refused, or that got no answer, is skipped so the next one is not held up; the
 *   refusal is a nudge like any failed transfer;
 * - pausing, changing and cancelling.
 */
import type { Recompute } from './recompute-types.js';
import { CADENCES, dueDates, type Schedule } from './commitments.js';
import { addDays, type Day } from './dates.js';
import { type Client } from './db.js';
import { Enricher } from './enrich.js';
import { emulatePaymentService, insertRequest, ownAccounts, type Order } from './payments.js';
import { EXPIRES_AFTER_DAYS, retryPayment, type TransferFollower } from './transfers.js';
import { nextDate, type Cadence } from './recurring.js';
import { evaluateRules, type RuleInput } from './nudges.js';
import { ensureRule } from './subscriptions.js';
import { isDay, money } from './values.js';
import { t } from './i18n.js';
import { locale } from './language.js';

export const SCHEDULED_SOON_RULE: RuleInput = {
  name: "A scheduled payment won't fit",
  trigger: { type: 'event', event: 'scheduled_payment_soon' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: 'Tomorrow {{amount}} to {{name}} does not fit ⚠️',
    body: '{{account}} has {{balance}}: {{short}} short. Add money to it, or change the date or pause the payment under Pay → Scheduled.',
  },
};
export const SCHEDULED_DONE_RULE: RuleInput = {
  name: 'A scheduled payment was made',
  trigger: { type: 'event', event: 'scheduled_payment_done' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: { title: '{{amount}} to {{name}} paid as planned ✅', body: 'From {{account}}. {{next}}' },
};
export const SCHEDULED_FAILED_RULE: RuleInput = {
  name: "A scheduled payment didn't go through",
  trigger: { type: 'event', event: 'scheduled_payment_failed' },
  condition: null,
  firingMode: 'level',
  cooldownDays: 0,
  message: {
    title: 'Scheduled {{amount}} to {{name}} did not go through ⚠️',
    body: '{{reason}} Nothing was moved and this date is skipped. {{next}} Make this one yourself under Pay if it is still needed.',
  },
};
const longDay = (d: Day) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString(locale(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** How far ahead a first date may be. */
export const MAX_AHEAD_DAYS = 366;
const FINAL_FAILED = ['rejected', 'failed', 'expired'];
export const dom = (d: Day, cadence: Cadence) =>
  ['weekly', 'four_weekly'].includes(cadence) ? undefined : Number(d.slice(8));

/** Reads the schedule of an order. Null means: now. Every refusal is a sentence for the user. */
export function readSchedule(v: unknown, today: Day): Schedule | null | { error: string; field: string } {
  if (v === undefined || v === null) return null;
  const b = v as { start?: unknown; cadence?: unknown; end?: unknown };
  if (!isDay(b.start)) return { error: t('Choose the date to pay on'), field: 'when' };
  if (b.start < today) return { error: t('The date to pay on cannot be in the past'), field: 'when' };
  if (b.start > addDays(today, MAX_AHEAD_DAYS))
    return { error: t('You can schedule at most a year ahead'), field: 'when' };
  const cadence = b.cadence === undefined || b.cadence === null || b.cadence === 'once' ? null : b.cadence;
  if (cadence !== null && !(CADENCES as unknown[]).includes(cadence))
    return {
      error: t('How often is one of: once, {list}', { list: CADENCES.join(', ').replace(/_/g, ' ') }),
      field: 'when',
    };
  let end: Day | null = null;
  if (cadence && b.end !== undefined && b.end !== null && b.end !== '') {
    if (!isDay(b.end)) return { error: t('Choose a valid last date'), field: 'when' };
    if (b.end < b.start) return { error: t('The last date cannot be before the first'), field: 'when' };
    end = b.end;
  }
  if (b.start === today && !cadence) return null;
  return { start: b.start, cadence: cadence as Cadence | null, end };
}

/** Stores a scheduled payment. Returns its id, or null when this key was used already. */
export async function schedulePayment(
  c: Client,
  userId: string,
  a: { o: Order; when: Schedule; nameCheck: string | null; payeeId: string | null; clientKey: string },
) {
  const other = a.o.to.kind === 'other' ? a.o.to : null,
    own = a.o.to.kind === 'own' ? a.o.to.account : null;
  const name = other?.name ?? own!.name;
  const e = (await Enricher.load(c)).enrich(a.o.description, name, -a.o.amount);
  const currency = (await c.query(`SELECT base_currency FROM app_user WHERE id = $1`, [userId])).rows[0]
    .base_currency as string;
  const row = (
    await c.query(
      `INSERT INTO payment_commitment (user_id, kind, external_id, account_id, counterparty_name, counterparty_account, description, amount, currency, due_date, cadence, end_date,
                                     merchant_id, category_id, origin, to_account_id, payee_id, name_check, confirmed_with, client_key)
     VALUES ($1, 'payment_order', 'app-' || gen_random_uuid(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'app', $13, $14, $15, $16, $17)
     ON CONFLICT DO NOTHING RETURNING id`,
      [
        userId,
        a.o.from.id,
        name,
        other?.iban ?? own!.ref,
        a.o.description || null,
        -a.o.amount,
        currency,
        a.when.start,
        a.when.cadence,
        a.when.end,
        e.merchantId,
        e.categoryId,
        own?.id ?? null,
        a.payeeId,
        a.nameCheck,
        other ? 'password' : 'own_accounts',
        a.clientKey,
      ],
    )
  ).rows[0];
  return (row?.id as string | undefined) ?? null;
}

/** The scheduled payments: yours from the Pay page and the payment orders your bank told about. */
export async function listScheduled(c: Pick<Client, 'query'>, userId: string) {
  const rows = (
    await c.query(
      `SELECT k.id, k.origin, k.account_id AS "fromId", coalesce(nullif(f.brand_name, ''), f.name) AS "fromAccount", k.to_account_id AS "toAccountId",
            coalesce(nullif(t.brand_name, ''), t.name, k.counterparty_name) AS "toName", k.counterparty_account AS "toRef", (k.to_account_id IS NULL) AS "toSomeoneElse",
            k.payee_id AS "payeeId", (-k.amount)::float8 AS amount, k.currency, k.description, k.due_date AS "nextDate", k.cadence, k.end_date AS "endDate",
            (k.paused_at IS NOT NULL) AS paused, k.name_check AS "nameCheck", k.created_at AS "createdAt",
            (SELECT json_build_object('id', r.id, 'status', r.status, 'reason', r.status_reason, 'dueOn', r.due_on)
               FROM transfer_request r WHERE r.commitment_id = k.id ORDER BY r.created_at DESC LIMIT 1) AS "lastRequest"
     FROM payment_commitment k JOIN account f ON f.id = k.account_id LEFT JOIN account t ON t.id = k.to_account_id
     WHERE k.user_id = $1 AND k.kind = 'payment_order' AND k.status = 'open' ORDER BY k.paused_at IS NOT NULL, k.due_date, k.created_at`,
      [userId],
    )
  ).rows;
  return rows.map((k) => ({
    ...k,
    nextDates: dueDates(k.nextDate, k.cadence, k.endDate, addDays(k.nextDate, 400)).slice(0, 3),
  }));
}

/** Moves an order past a date: to its next date, or done when there is none. */
async function advance(
  c: Client,
  k: { id: string; due_date: Day; cadence: Cadence | null; end_date: Day | null },
  done: 'collected' | 'cancelled',
) {
  const next = k.cadence ? nextDate(k.due_date, k.cadence, dom(k.due_date, k.cadence)) : null;
  if (next && (!k.end_date || next <= k.end_date))
    await c.query(`UPDATE payment_commitment SET due_date = $2, updated_at = now() WHERE id = $1`, [k.id, next]);
  else await c.query(`UPDATE payment_commitment SET status = $2, updated_at = now() WHERE id = $1`, [k.id, done]);
}

/** The bank refused a date or did not answer: the order moves on to its next date. */
export async function skipScheduledDate(c: Client, requestId: string) {
  const k = (
    await c.query(
      `SELECT k.id, k.due_date, k.cadence, k.end_date FROM transfer_request r JOIN payment_commitment k ON k.id = r.commitment_id AND k.due_date = r.due_on AND k.status = 'open'
     WHERE r.id = $1 FOR UPDATE OF k`,
      [requestId],
    )
  ).rows[0];
  if (k) await advance(c, k, 'cancelled');
}

/**
 * The daily run for one user: asks the bank for every date that is due and moves orders on past
 * dates that ended without the money moving. Returns the requests it wrote.
 */
export async function runScheduled(c: Client, userId: string, today: Day): Promise<string[]> {
  const due = (
    await c.query(
      `SELECT id, account_id, to_account_id, payee_id, counterparty_name, counterparty_account, description, (-amount)::float8 AS amount, due_date, cadence, end_date, name_check
     FROM payment_commitment WHERE user_id = $1 AND origin = 'app' AND kind = 'payment_order' AND status = 'open' AND paused_at IS NULL AND due_date <= $2
     ORDER BY due_date FOR UPDATE`,
      [userId, today],
    )
  ).rows;
  if (!due.length) return [];
  const accounts = await ownAccounts(c, userId);
  const written: string[] = [];
  for (const k of due) {
    const req = (
      await c.query(`SELECT status FROM transfer_request WHERE commitment_id = $1 AND due_on = $2`, [k.id, k.due_date])
    ).rows[0];
    if (req) {
      // Refused or no answer: this date is skipped. Executed without a booking a week later: done all the same.
      if (FINAL_FAILED.includes(req.status)) await advance(c, k, 'cancelled');
      else if (req.status === 'executed' && k.due_date < addDays(today, -7)) await advance(c, k, 'collected');
      continue;
    }
    const from = accounts.find((a) => a.id === k.account_id);
    const toOwn = k.to_account_id ? accounts.find((a) => a.id === k.to_account_id) : null;
    if (!from || (k.to_account_id && !toOwn)) {
      await c.query(`UPDATE payment_commitment SET status = 'cancelled', updated_at = now() WHERE id = $1`, [k.id]);
      continue;
    }
    const o: Order = {
      from,
      amount: k.amount,
      description: k.description ?? '',
      to: toOwn
        ? { kind: 'own', account: toOwn }
        : { kind: 'other', name: k.counterparty_name, iban: k.counterparty_account, payeeId: k.payee_id },
    };
    const id = await insertRequest(c, userId, {
      o,
      nameCheck: k.name_check,
      payeeId: k.payee_id,
      clientKey: null,
      commitmentId: k.id,
      dueOn: k.due_date,
    });
    if (id) {
      written.push(id);
      if (k.payee_id) await c.query(`UPDATE payee SET last_paid_at = now() WHERE id = $1`, [k.payee_id]);
    }
  }
  return written;
}

/** The day before: warns about scheduled payments that the account they come from cannot pay. */
export async function warnScheduled(c: Client, userId: string, today: Day) {
  const tomorrow = addDays(today, 1);
  const soon = (
    await c.query(
      `SELECT k.id, k.counterparty_name AS name, (-k.amount)::float8 AS amount, k.due_date, coalesce(nullif(a.brand_name, ''), a.name) AS account, coalesce(a.balance, 0)::float8 AS balance,
            a.external_ref AS account_ref,
            coalesce(nullif(t.brand_name, ''), t.name) AS to_name
     FROM payment_commitment k JOIN account a ON a.id = k.account_id LEFT JOIN account t ON t.id = k.to_account_id
     WHERE k.user_id = $1 AND k.origin = 'app' AND k.kind = 'payment_order' AND k.status = 'open' AND k.paused_at IS NULL AND k.due_date = $2`,
      [userId, tomorrow],
    )
  ).rows;
  // Several on one day share the balance: each is checked against what the earlier ones leave.
  const left = new Map<string, number>();
  const short = [];
  for (const k of soon) {
    const has = left.get(k.account) ?? k.balance;
    left.set(k.account, has - k.amount);
    const missing = k.amount - Math.max(0, has);
    if (k.amount > has)
      short.push({
        id: k.id,
        name: k.to_name ?? k.name,
        amount: k.amount,
        date: k.due_date,
        key: 'soon',
        vars: {
          amount: money(k.amount),
          name: k.to_name ?? k.name,
          account: k.account,
          balance: money(Math.max(0, has)),
          short: money(missing),
        },
        // Money into the account, of exactly what is missing; or the order itself, to pause or move.
        actions: [
          {
            label: t('Add {amount}', { amount: money(missing) }),
            screen: 'pay' as const,
            payment: {
              iban: k.account_ref,
              amount: missing,
              description: t('For {name} tomorrow', { name: k.to_name ?? k.name }),
            },
          },
          { label: t('Pause or move it'), screen: 'pay' as const, item: 'scheduled' },
        ],
      });
  }
  if (!short.length) return 0;
  await ensureRule(c, userId, 'scheduled_payment_soon', SCHEDULED_SOON_RULE);
  return evaluateRules(c, userId, today, 'scheduled_payment_soon', short);
}

/**
 * Follows transfers (see transfers.ts): the transfer of a scheduled payment that was executed is
 * reported as paid; one that did not go through moves the order on to its next date at once, so
 * the outlook stops counting it, and is reported as not paid.
 */
export const scheduledFollower: TransferFollower = async (c, userId, outcome, today) => {
  if (!outcome.commitmentId) return false;
  if (outcome.status === 'executed') {
    await scheduledOutcome(c, userId, outcome.requestId, today, 'done');
    return false;
  }
  await skipScheduledDate(c, outcome.requestId);
  await scheduledOutcome(
    c,
    userId,
    outcome.requestId,
    today,
    'failed',
    outcome.reason ||
      (outcome.status === 'expired'
        ? t('The bank did not answer within {days} days.', { days: EXPIRES_AFTER_DAYS })
        : t('The bank refused it.')),
  );
  return true;
};

/** Tells how a date of a scheduled payment ended: paid, or not (the date is then skipped). */
export async function scheduledOutcome(
  c: Client,
  userId: string,
  requestId: string,
  today: Day,
  outcome: 'done' | 'failed',
  reason?: string,
) {
  const r = (
    await c.query(
      `SELECT r.amount::float8 AS amount, r.due_on, coalesce(nullif(t.brand_name, ''), t.name, r.creditor_name) AS name, coalesce(nullif(f.brand_name, ''), f.name) AS account,
            k.id AS order_id, k.status, k.due_date, k.cadence, k.end_date
     FROM transfer_request r JOIN account f ON f.id = r.from_account_id LEFT JOIN account t ON t.id = r.to_account_id JOIN payment_commitment k ON k.id = r.commitment_id
     WHERE r.id = $1`,
      [requestId],
    )
  ).rows[0];
  if (!r) return;
  // The next date after this one, whether or not the order moved on already.
  const next =
    r.status === 'open'
      ? dueDates(r.due_date, r.cadence, r.end_date, addDays(r.due_date, 800)).find((d) => d > r.due_on)
      : undefined;
  const vars = {
    amount: money(r.amount),
    name: r.name,
    account: r.account,
    reason: reason ? (/[.!?]$/.test(reason) ? reason : `${reason}.`) : '',
    next: next
      ? t('The next one is on {date}.', { date: longDay(next) })
      : r.cadence
        ? t('That was the last one.')
        : '',
  };
  const rule = outcome === 'done' ? SCHEDULED_DONE_RULE : SCHEDULED_FAILED_RULE,
    event = outcome === 'done' ? 'scheduled_payment_done' : 'scheduled_payment_failed';
  await ensureRule(c, userId, event, rule);
  // One that did not go through can be paid by hand: the same payment, filled in on Pay.
  const actions =
    outcome === 'failed'
      ? [{ label: t('Pay it now'), screen: 'pay' as const, payment: await retryPayment(c, userId, requestId) }]
      : [];
  await evaluateRules(c, userId, today, event, [
    { id: r.order_id, name: r.name, amount: r.amount, date: r.due_on, key: outcome, vars, actions },
  ]);
}

/** Hands the requests of a run to the stand-in bank (it only answers for the example accounts). */
export function askBank(userId: string, ids: string[], recompute: Recompute) {
  for (const id of ids) void emulatePaymentService(userId, id, recompute);
}
