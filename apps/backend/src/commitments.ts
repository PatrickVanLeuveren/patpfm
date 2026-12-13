/**
 * Payments that are known before they happen: direct debits a creditor announced (an invoice)
 * and payment orders the user scheduled at the bank, once or repeating.
 *
 * They make the outlook exact where it would otherwise be a prediction:
 *  - an announced payment replaces the predicted payment of the same pattern around that date;
 *  - when the booking arrives, the announcement is settled against it and leaves the outlook.
 */
import type { Client } from './db.js';
import { addDays, diffDays, type Day } from './dates.js';
import { Enricher } from './enrich.js';
import { HORIZON_DAYS } from './forecast.js';
import { nextDate, type Cadence } from './recurring.js';
import { UNKNOWN_MERCHANT } from './reference.js';

export type CommitmentKind = 'direct_debit' | 'payment_order';
export const CADENCES: Cadence[] = ['weekly', 'four_weekly', 'monthly', 'quarterly', 'half_yearly', 'yearly'];

export interface CommitmentInput {
  kind: CommitmentKind;
  externalId: string;
  accountRef: string;
  counterpartyName: string;
  counterpartyAccount?: string | null;
  creditorId?: string | null;
  mandateId?: string | null;
  description?: string | null;
  amount: number; // cents, positive: what leaves the account
  currency?: string;
  dueDate: Day;
  cadence?: Cadence | null; // payment orders only; null = once
  endDate?: Day | null;
  cancel?: boolean;
}

/** How a counterparty is written in a pattern without a known merchant (same rule as the detection). */
export const counterpartyKey = (name: string) => name.toUpperCase().replace(/\d+/g, '').trim();
/** How far a predicted date may be from the announced one and still be the same payment. */
const WINDOW: Record<string, number> = { weekly: 3, four_weekly: 10, monthly: 12, quarterly: 25, half_yearly: 40, yearly: 60 };

/** The dates an open commitment still has inside the horizon. */
export function dueDates(dueDate: Day, cadence: Cadence | null, endDate: Day | null, until: Day): Day[] {
  const out: Day[] = [];
  const dom = cadence && !['weekly', 'four_weekly'].includes(cadence) ? Number(dueDate.slice(8)) : undefined;
  for (let d = dueDate, i = 0; d <= until && (!endDate || d <= endDate) && i < 120; i++) {
    out.push(d);
    if (!cadence) break;
    d = nextDate(d, cadence, dom);
  }
  return out;
}

export async function upsertCommitments(c: Client, userId: string, items: CommitmentInput[]) {
  const res = { received: items.length, added: 0, updated: 0, cancelled: 0, unknownAccount: 0, alreadySettled: 0 };
  if (!items.length) return res;
  const enricher = await Enricher.load(c);
  const accounts = new Map<string, { id: string; currency: string }>(
    (await c.query(`SELECT id, external_ref, currency FROM account WHERE user_id = $1`, [userId])).rows.map((r) => [r.external_ref, r]));
  for (const it of items) {
    const existing = (await c.query(`SELECT id, status FROM payment_commitment WHERE user_id = $1 AND kind = $2 AND external_id = $3`, [userId, it.kind, it.externalId])).rows[0];
    if (it.cancel) {
      if (existing?.status === 'open') { await c.query(`UPDATE payment_commitment SET status = 'cancelled', updated_at = now() WHERE id = $1`, [existing.id]); res.cancelled++; }
      continue;
    }
    const account = accounts.get(it.accountRef);
    if (!account) { res.unknownAccount++; continue; }
    if (existing && existing.status !== 'open') { res.alreadySettled++; continue; } // collected is final
    const e = enricher.enrich(it.description ?? '', it.counterpartyName, -it.amount);
    const args = [userId, it.kind, it.externalId, account.id, it.counterpartyName, it.counterpartyAccount ?? null, it.creditorId ?? null, it.mandateId ?? null,
      it.description ?? null, -Math.abs(it.amount), it.currency ?? account.currency, it.dueDate, it.cadence ?? null, it.endDate ?? null, e.merchantId, e.categoryId];
    await c.query(
      `INSERT INTO payment_commitment (user_id, kind, external_id, account_id, counterparty_name, counterparty_account, creditor_id, mandate_id, description,
                                       amount, currency, due_date, cadence, end_date, merchant_id, category_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       ON CONFLICT (user_id, kind, external_id) DO UPDATE SET account_id = EXCLUDED.account_id, counterparty_name = EXCLUDED.counterparty_name,
         counterparty_account = EXCLUDED.counterparty_account, creditor_id = EXCLUDED.creditor_id, mandate_id = EXCLUDED.mandate_id, description = EXCLUDED.description,
         amount = EXCLUDED.amount, currency = EXCLUDED.currency, due_date = EXCLUDED.due_date, cadence = EXCLUDED.cadence, end_date = EXCLUDED.end_date,
         merchant_id = EXCLUDED.merchant_id, category_id = EXCLUDED.category_id, updated_at = now()`, args);
    if (existing) res.updated++; else res.added++;
  }
  return res;
}

/** Records that a booking paid a commitment: a single one is done, a repeating order moves to its next date. */
async function settle(c: Client, k: { id: string; due_date: Day; cadence: Cadence | null; end_date: Day | null }, transactionId: string, bookingDate: Day) {
  const done = await c.query(
    `INSERT INTO commitment_settlement (commitment_id, transaction_id, due_date, booking_date) VALUES ($1,$2,$3,$4) ON CONFLICT (transaction_id) DO NOTHING`,
    [k.id, transactionId, k.due_date, bookingDate]);
  if (!done.rowCount) return false;
  const next = k.cadence ? nextDate(k.due_date, k.cadence, ['weekly', 'four_weekly'].includes(k.cadence) ? undefined : Number(k.due_date.slice(8))) : null;
  if (next && (!k.end_date || next <= k.end_date)) await c.query(`UPDATE payment_commitment SET due_date = $2, updated_at = now() WHERE id = $1`, [k.id, next]);
  else await c.query(`UPDATE payment_commitment SET status = 'collected', updated_at = now() WHERE id = $1`, [k.id]);
  return true;
}

/** A booking that names its direct debit or payment order is settled against it, whatever the amount turned out to be. */
export async function settleByReference(c: Client, userId: string, kind: CommitmentKind, externalId: string, transactionExternalId: string) {
  const k = (await c.query(`SELECT id, due_date, cadence, end_date FROM payment_commitment WHERE user_id = $1 AND kind = $2 AND external_id = $3 AND status = 'open'`, [userId, kind, externalId])).rows[0];
  const t = (await c.query(
    `SELECT t.id, t.booking_date FROM transaction_key x JOIN transaction t ON t.id = x.transaction_id AND t.booking_date = x.booking_date
     WHERE x.user_id = $1 AND x.external_id = $2 AND t.status = 'booked'`, [userId, transactionExternalId])).rows[0];
  return k && t ? settle(c, k, t.id, t.booking_date) : false;
}

/**
 * Finds the bookings that paid open commitments: same account and amount, around the due date,
 * and the same counterparty (by merchant, name or account number). Returns how many were settled.
 */
export async function settleCommitments(c: Client, userId: string, today: Day): Promise<number> {
  let settled = 0;
  // A repeating order can be several bookings behind (a first load of history); each pass settles one date.
  for (let pass = 0; pass < 24; pass++) {
    const open = (await c.query(
      `SELECT id, account_id, amount, due_date, cadence, end_date, merchant_id, counterparty_name, counterparty_account
       FROM payment_commitment WHERE user_id = $1 AND status = 'open' AND due_date <= $2::date + 7 ORDER BY due_date`, [userId, today])).rows;
    let any = false;
    for (const k of open) {
      const t = (await c.query(
        `SELECT t.id, t.booking_date FROM transaction t
         WHERE t.user_id = $1 AND t.account_id = $2 AND t.status = 'booked' AND t.amount = $3
           AND t.booking_date BETWEEN $4::date - 7 AND $4::date + 14
           AND ((t.merchant_id = $5 AND $5 <> $6) OR upper(t.counterparty_name) = upper($7) OR (t.counterparty_account IS NOT NULL AND t.counterparty_account = $8))
           AND NOT EXISTS (SELECT 1 FROM commitment_settlement s WHERE s.transaction_id = t.id)
         ORDER BY abs(t.booking_date - $4::date), t.booking_date LIMIT 1`,
        [userId, k.account_id, k.amount, k.due_date, k.merchant_id, UNKNOWN_MERCHANT, k.counterparty_name, k.counterparty_account])).rows[0];
      if (t && (await settle(c, k, t.id, t.booking_date))) { settled++; any = true; }
    }
    if (!any) break;
  }
  return settled;
}

/**
 * Puts the open commitments in the outlook and takes out the predictions they make redundant.
 * Runs after the predicted items were rebuilt.
 */
export async function applyCommitments(c: Client, userId: string, today: Day, graceDays: number) {
  await c.query(`DELETE FROM forecast_item WHERE user_id = $1 AND source IN ('direct_debit','payment_order')`, [userId]);
  await c.query(`UPDATE payment_commitment SET replaces_series_id = NULL, replaces_amount = NULL, replaces_date = NULL WHERE user_id = $1 AND status = 'open'`, [userId]);
  // The links are made again below: a payment order that was cancelled or collected no longer sets the end of its pattern.
  await c.query(
    `UPDATE recurring_series SET commitment_id = NULL, end_date = CASE WHEN end_source = 'bank' THEN NULL ELSE end_date END,
            end_source = CASE WHEN end_source = 'bank' THEN NULL ELSE end_source END WHERE user_id = $1 AND (commitment_id IS NOT NULL OR end_source = 'bank')`, [userId]);
  const open = (await c.query(
    `SELECT k.id, k.kind, k.account_id, k.amount, k.currency, k.due_date, k.cadence, k.end_date, k.merchant_id, k.category_id, k.counterparty_name,
            k.to_account_id, coalesce(nullif(a.brand_name, ''), a.name) AS from_name
     FROM payment_commitment k JOIN account a ON a.id = k.account_id AND a.status = 'active'
     WHERE k.user_id = $1 AND k.status = 'open' AND k.paused_at IS NULL ORDER BY k.due_date`, [userId])).rows;
  const until = addDays(today, HORIZON_DAYS);
  for (const k of open) {
    // The pattern this payment belongs to, when the detection knows one.
    const series = (await c.query(
      `SELECT id, cadence FROM recurring_series WHERE user_id = $1 AND account_id = $2 AND direction = 'out' AND status = 'active'
         AND ((merchant_id = $3 AND $3 <> $4) OR (merchant_id = $4 AND upper(label) = $5)) LIMIT 1`,
      [userId, k.account_id, k.merchant_id, UNKNOWN_MERCHANT, counterpartyKey(k.counterparty_name)])).rows[0];
    let stop: Day | null = k.end_date;
    if (series && k.cadence) {
      // A repeating payment order is the pattern itself, as the bank knows it: the pattern takes it along, with its last date.
      // An end date the user gave wins.
      const end = (await c.query(
        `UPDATE recurring_series SET commitment_id = $2,
                end_date = CASE WHEN end_source = 'user' THEN end_date ELSE $3::date END,
                end_source = CASE WHEN end_source = 'user' THEN 'user' WHEN $3::date IS NULL THEN NULL ELSE 'bank' END
         WHERE id = $1 RETURNING end_date`, [series.id, k.id, k.end_date])).rows[0].end_date;
      if (end) await c.query(`DELETE FROM forecast_item WHERE user_id = $1 AND source = 'recurring' AND recurring_series_id = $2 AND expected_date > $3`, [userId, series.id, end]);
      // The user's last payment before the order's last date stops the order's dates too.
      if (end && (!stop || end < stop)) stop = end;
    }
    for (const [i, date] of dueDates(k.due_date, k.cadence, stop, until).entries()) {
      if (series) {
        const gone = (await c.query(
          `DELETE FROM forecast_item WHERE id = (
             SELECT id FROM forecast_item WHERE user_id = $1 AND source = 'recurring' AND recurring_series_id = $2 AND abs(expected_date - $3::date) <= $4
             ORDER BY abs(expected_date - $3::date) LIMIT 1) RETURNING amount_expected, expected_date`,
          [userId, series.id, date, WINDOW[series.cadence] ?? 12])).rows[0];
        if (gone && i === 0)
          await c.query(`UPDATE payment_commitment SET replaces_series_id = $2, replaces_amount = $3, replaces_date = $4 WHERE id = $1`, [k.id, series.id, gone.amount_expected, gone.expected_date]);
      }
      // A reservation for it already lowered the balance; counting the announcement too would count it twice.
      if (i === 0 && (await c.query(
        `SELECT 1 FROM transaction t WHERE t.user_id = $1 AND t.account_id = $2 AND t.status = 'pending' AND t.amount = $3 AND t.booking_date BETWEEN $4::date - 7 AND $4::date + 14
           AND (upper(t.counterparty_name) = upper($5) OR (t.merchant_id = $6 AND $6 <> $7)) LIMIT 1`,
        [userId, k.account_id, k.amount, date, k.counterparty_name, k.merchant_id, UNKNOWN_MERCHANT])).rowCount) continue;
      await c.query(
        `INSERT INTO forecast_item (user_id, account_id, expected_date, amount_expected, amount_min, amount_max, currency, source, recurring_series_id,
                                    category_id, certainty, status, label, commitment_id)
         VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,1,$10,$11,$12)`,
        [userId, k.account_id, date, k.amount, Math.abs(k.amount), k.currency, k.kind, series?.id ?? null, k.category_id,
         diffDays(today, date) > graceDays ? 'missed' : 'expected', k.counterparty_name, k.id]);
      // A transfer to one of your own accounts arrives there too: without it free to spend would count
      // money moved between two accounts that both count as money gone.
      if (k.to_account_id)
        await c.query(
          `INSERT INTO forecast_item (user_id, account_id, expected_date, amount_expected, amount_min, amount_max, currency, source, certainty, status, label, commitment_id)
           SELECT $1, a.id, $3, $4, $4, $4, $5, $6, 1, $7, $8, $9 FROM account a WHERE a.id = $2 AND a.status = 'active'`,
          [userId, k.to_account_id, date, Math.abs(k.amount), k.currency, k.kind, diffDays(today, date) > graceDays ? 'missed' : 'expected', `From ${k.from_name}`, k.id]);
    }
  }
}
