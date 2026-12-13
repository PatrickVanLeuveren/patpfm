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
const WINDOW: Record<string, number> = {
  weekly: 3,
  four_weekly: 10,
  monthly: 12,
  quarterly: 25,
  half_yearly: 40,
  yearly: 60,
};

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
    (await c.query(`SELECT id, external_ref, currency FROM account WHERE user_id = $1`, [userId])).rows.map((r) => [
      r.external_ref,
      r,
    ]),
  );
  for (const it of items) {
    const existing = (
      await c.query(`SELECT id, status FROM payment_commitment WHERE user_id = $1 AND kind = $2 AND external_id = $3`, [
        userId,
        it.kind,
        it.externalId,
      ])
    ).rows[0];
    if (it.cancel) {
      if (existing?.status === 'open') {
        await c.query(`UPDATE payment_commitment SET status = 'cancelled', updated_at = now() WHERE id = $1`, [
          existing.id,
        ]);
        res.cancelled++;
      }
      continue;
    }
    const account = accounts.get(it.accountRef);
    if (!account) {
      res.unknownAccount++;
      continue;
    }
    if (existing && existing.status !== 'open') {
      res.alreadySettled++;
      continue;
    } // collected is final
    const e = enricher.enrich(it.description ?? '', it.counterpartyName, -it.amount);
    const args = [
      userId,
      it.kind,
      it.externalId,
      account.id,
      it.counterpartyName,
      it.counterpartyAccount ?? null,
      it.creditorId ?? null,
      it.mandateId ?? null,
      it.description ?? null,
      -Math.abs(it.amount),
      it.currency ?? account.currency,
      it.dueDate,
      it.cadence ?? null,
      it.endDate ?? null,
      e.merchantId,
      e.categoryId,
    ];
    await c.query(
      `INSERT INTO payment_commitment (user_id, kind, external_id, account_id, counterparty_name, counterparty_account, creditor_id, mandate_id, description,
                                       amount, currency, due_date, cadence, end_date, merchant_id, category_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       ON CONFLICT (user_id, kind, external_id) DO UPDATE SET account_id = EXCLUDED.account_id, counterparty_name = EXCLUDED.counterparty_name,
         counterparty_account = EXCLUDED.counterparty_account, creditor_id = EXCLUDED.creditor_id, mandate_id = EXCLUDED.mandate_id, description = EXCLUDED.description,
         amount = EXCLUDED.amount, currency = EXCLUDED.currency, due_date = EXCLUDED.due_date, cadence = EXCLUDED.cadence, end_date = EXCLUDED.end_date,
         merchant_id = EXCLUDED.merchant_id, category_id = EXCLUDED.category_id, updated_at = now()`,
      args,
    );
    if (existing) res.updated++;
    else res.added++;
  }
  return res;
}

/** Records that a booking paid a commitment: a single one is done, a repeating order moves to its next date. */
async function settle(
  c: Client,
  k: { id: string; due_date: Day; cadence: Cadence | null; end_date: Day | null },
  transactionId: string,
  bookingDate: Day,
) {
  const done = await c.query(
    `INSERT INTO commitment_settlement (commitment_id, transaction_id, due_date, booking_date) VALUES ($1,$2,$3,$4) ON CONFLICT (transaction_id) DO NOTHING`,
    [k.id, transactionId, k.due_date, bookingDate],
  );
  if (!done.rowCount) return false;
  const next = k.cadence
    ? nextDate(
        k.due_date,
        k.cadence,
        ['weekly', 'four_weekly'].includes(k.cadence) ? undefined : Number(k.due_date.slice(8)),
      )
    : null;
  if (next && (!k.end_date || next <= k.end_date))
    await c.query(`UPDATE payment_commitment SET due_date = $2, updated_at = now() WHERE id = $1`, [k.id, next]);
  else await c.query(`UPDATE payment_commitment SET status = 'collected', updated_at = now() WHERE id = $1`, [k.id]);
  return true;
}

/** A booking that names its direct debit or payment order is settled against it, whatever the amount turned out to be. */
export async function settleByReference(
  c: Client,
  userId: string,
  kind: CommitmentKind,
  externalId: string,
  transactionExternalId: string,
) {
  const k = (
    await c.query(
      `SELECT id, due_date, cadence, end_date FROM payment_commitment WHERE user_id = $1 AND kind = $2 AND external_id = $3 AND status = 'open'`,
      [userId, kind, externalId],
    )
  ).rows[0];
  const t = (
    await c.query(
      `SELECT t.id, t.booking_date FROM transaction_key x JOIN transaction t ON t.id = x.transaction_id AND t.booking_date = x.booking_date
     WHERE x.user_id = $1 AND x.external_id = $2 AND t.status = 'booked'`,
      [userId, transactionExternalId],
    )
  ).rows[0];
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
    const open = (
      await c.query(
        `SELECT id, account_id, amount, due_date, cadence, end_date, merchant_id, counterparty_name, counterparty_account
       FROM payment_commitment WHERE user_id = $1 AND status = 'open' AND due_date <= $2::date + 7 ORDER BY due_date`,
        [userId, today],
      )
    ).rows;
    let any = false;
    for (const k of open) {
      const t = (
        await c.query(
          `SELECT t.id, t.booking_date FROM transaction t
         WHERE t.user_id = $1 AND t.account_id = $2 AND t.status = 'booked' AND t.amount = $3
           AND t.booking_date BETWEEN $4::date - 7 AND $4::date + 14
           AND ((t.merchant_id = $5 AND $5 <> $6) OR upper(t.counterparty_name) = upper($7) OR (t.counterparty_account IS NOT NULL AND t.counterparty_account = $8))
           AND NOT EXISTS (SELECT 1 FROM commitment_settlement s WHERE s.transaction_id = t.id)
         ORDER BY abs(t.booking_date - $4::date), t.booking_date LIMIT 1`,
          [
            userId,
            k.account_id,
            k.amount,
            k.due_date,
            k.merchant_id,
            UNKNOWN_MERCHANT,
            k.counterparty_name,
            k.counterparty_account,
          ],
        )
      ).rows[0];
      if (t && (await settle(c, k, t.id, t.booking_date))) {
        settled++;
        any = true;
      }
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
  await c.query(`DELETE FROM forecast_item WHERE user_id = $1 AND source IN ('direct_debit','payment_order')`, [
    userId,
  ]);
  await c.query(
    `UPDATE payment_commitment SET replaces_series_id = NULL, replaces_amount = NULL, replaces_date = NULL WHERE user_id = $1 AND status = 'open'`,
    [userId],
  );
  // The links are made again below, so they always follow the bank's current orders.
  await c.query(
    `UPDATE recurring_series SET commitment_id = NULL, end_date = CASE WHEN end_source = 'bank' THEN NULL ELSE end_date END,
            end_source = CASE WHEN end_source = 'bank' THEN NULL ELSE end_source END WHERE user_id = $1 AND (commitment_id IS NOT NULL OR end_source = 'bank')`,
    [userId],
  );
  // A payment order to the account number of one of your own accounts is a transfer between your accounts:
  // it is predicted on both sides.
  await c.query(
    `UPDATE payment_commitment k SET to_account_id = o.id FROM account o
     WHERE k.user_id = $1 AND k.to_account_id IS NULL AND k.counterparty_account IS NOT NULL AND o.user_id = k.user_id AND o.status = 'active'
       AND o.id <> k.account_id AND upper(replace(o.external_ref, ' ', '')) = upper(replace(k.counterparty_account, ' ', ''))`,
    [userId],
  );
  const own =
    (await c.query(`SELECT id FROM category WHERE owner_user_id IS NULL AND path = 'transfers.own_accounts'`)).rows[0]
      ?.id ?? null;
  const until = addDays(today, HORIZON_DAYS);
  /**
   * The pattern on the receiving account of a transfer between your own accounts: money coming in
   * from the account it leaves, or a transfer pattern there, the closest amount first.
   */
  const incomingFor = async (k: { account_id: string; to_account_id: string | null; amount: number }) =>
    k.to_account_id
      ? ((
          await c.query(
            `SELECT s.id, s.cadence, s.last_seen FROM recurring_series s
       WHERE s.user_id = $1 AND s.account_id = $2 AND s.direction = 'in' AND s.status = 'active'
         AND (s.type = 'transfer' OR EXISTS (SELECT 1 FROM transaction t JOIN account f ON f.id = $3
                WHERE t.user_id = $1 AND t.recurring_series_id = s.id AND t.booking_date > $4::date - 400
                  AND upper(replace(t.counterparty_account, ' ', '')) = upper(replace(f.external_ref, ' ', ''))))
       ORDER BY abs(abs(s.amount_expected) - abs($5::bigint)) LIMIT 1`,
            [userId, k.to_account_id, k.account_id, today, k.amount],
          )
        ).rows[0] as { id: string; cadence: string; last_seen: Day | null } | undefined)
      : undefined;
  /**
   * The pattern a payment belongs to: same account, and the same merchant, the same counterparty
   * text, or a recent transaction of the pattern to the same account number or name. With several,
   * the one with the closest amount (two loan parts at one lender).
   */
  const seriesFor = async (k: {
    account_id: string;
    merchant_id: string | null;
    counterparty_name: string;
    counterparty_account: string | null;
    amount: number;
  }) =>
    (
      await c.query(
        `SELECT s.id, s.cadence, s.last_seen FROM recurring_series s
       WHERE s.user_id = $1 AND s.account_id = $2 AND s.direction = 'out' AND s.status = 'active'
         AND ((s.merchant_id = $3 AND $3 <> $4) OR (s.merchant_id = $4 AND upper(s.label) = $5)
              OR EXISTS (SELECT 1 FROM transaction t WHERE t.user_id = $1 AND t.recurring_series_id = s.id AND t.booking_date > $8::date - 400
                           AND ((t.counterparty_account IS NOT NULL AND t.counterparty_account = $6) OR upper(t.counterparty_name) = upper($7))))
       ORDER BY coalesce(s.merchant_id = $3 AND $3 <> $4, false) DESC, abs(abs(s.amount_expected) - abs($9::bigint)) LIMIT 1`,
        [
          userId,
          k.account_id,
          k.merchant_id,
          UNKNOWN_MERCHANT,
          counterpartyKey(k.counterparty_name),
          k.counterparty_account,
          k.counterparty_name,
          today,
          k.amount,
        ],
      )
    ).rows[0] as { id: string; cadence: string; last_seen: Day | null } | undefined;

  // A standing order that ran out or was cancelled still says when its pattern stopped: the last
  // payment. Unless payments went on after it, the pattern is not predicted beyond that date.
  const ended = (
    await c.query(
      `SELECT k.id, k.account_id, k.to_account_id, k.amount, k.merchant_id, k.counterparty_name, k.counterparty_account,
            CASE WHEN k.status = 'collected' THEN k.end_date
                 ELSE coalesce((SELECT max(x.due_date) FROM commitment_settlement x WHERE x.commitment_id = k.id), k.updated_at::date) END AS stop
     FROM payment_commitment k
     WHERE k.user_id = $1 AND k.kind = 'payment_order' AND k.cadence IS NOT NULL AND k.updated_at > now() - interval '400 days'
       AND (k.status = 'cancelled' OR (k.status = 'collected' AND k.end_date IS NOT NULL)) ORDER BY k.updated_at`,
      [userId],
    )
  ).rows;
  for (const k of ended) {
    for (const series of [await seriesFor(k), await incomingFor(k)]) {
      if (!series || (series.last_seen && series.last_seen > addDays(k.stop, WINDOW[series.cadence] ?? 12))) continue;
      await c.query(
        `UPDATE recurring_series SET commitment_id = $2, end_date = $3, end_source = 'bank' WHERE id = $1`,
        [series.id, k.id, k.stop],
      );
      await c.query(
        `DELETE FROM forecast_item WHERE user_id = $1 AND source = 'recurring' AND recurring_series_id = $2 AND expected_date > $3`,
        [userId, series.id, k.stop],
      );
    }
  }

  const open = (
    await c.query(
      `SELECT k.id, k.kind, k.account_id, k.amount, k.currency, k.due_date, k.cadence, k.end_date, k.merchant_id, k.category_id, k.counterparty_name,
            k.counterparty_account, k.to_account_id, coalesce(nullif(a.brand_name, ''), a.name) AS from_name, coalesce(nullif(ta.brand_name, ''), ta.name) AS to_name
     FROM payment_commitment k JOIN account a ON a.id = k.account_id AND a.status = 'active' LEFT JOIN account ta ON ta.id = k.to_account_id
     WHERE k.user_id = $1 AND k.status = 'open' AND k.paused_at IS NULL ORDER BY k.due_date`,
      [userId],
    )
  ).rows;
  for (const k of open) {
    const series = await seriesFor(k);
    // The receiving side of a transfer between your own accounts follows the order the same way.
    const incoming = await incomingFor(k);
    if (incoming && k.cadence)
      await c.query(
        `UPDATE recurring_series SET commitment_id = $2, end_date = $3::date, end_source = CASE WHEN $3::date IS NULL THEN NULL ELSE 'bank' END WHERE id = $1`,
        [incoming.id, k.id, k.end_date],
      );
    let stop: Day | null = k.end_date;
    // A repeating payment order is the pattern itself, as the bank knows it, and comes before what the
    // detection found: its amount, its dates and its last date. The predicted payments of the pattern
    // make way for the order's dates, so nothing is counted twice.
    const leads = !!series && !!k.cadence && k.kind === 'payment_order';
    if (leads) {
      await c.query(
        `UPDATE recurring_series SET commitment_id = $2, end_date = $3::date, end_source = CASE WHEN $3::date IS NULL THEN NULL ELSE 'bank' END WHERE id = $1`,
        [series!.id, k.id, k.end_date],
      );
    } else if (series && k.cadence) {
      // A repeating direct debit: the user's last payment, if they gave one, stops it.
      const end = (
        await c.query(
          `UPDATE recurring_series SET commitment_id = $2,
                end_date = CASE WHEN end_source = 'user' THEN end_date ELSE $3::date END,
                end_source = CASE WHEN end_source = 'user' THEN 'user' WHEN $3::date IS NULL THEN NULL ELSE 'bank' END
         WHERE id = $1 RETURNING end_date`,
          [series.id, k.id, k.end_date],
        )
      ).rows[0].end_date;
      if (end && (!stop || end < stop)) stop = end;
    }
    for (const [i, date] of dueDates(k.due_date, k.cadence, stop, until).entries()) {
      if (series) {
        const gone = (
          await c.query(
            `DELETE FROM forecast_item WHERE id = (
             SELECT id FROM forecast_item WHERE user_id = $1 AND source = 'recurring' AND recurring_series_id = $2 AND abs(expected_date - $3::date) <= $4
             ORDER BY abs(expected_date - $3::date) LIMIT 1) RETURNING amount_expected, expected_date`,
            [userId, series.id, date, WINDOW[series.cadence] ?? 12],
          )
        ).rows[0];
        if (gone && i === 0)
          await c.query(
            `UPDATE payment_commitment SET replaces_series_id = $2, replaces_amount = $3, replaces_date = $4 WHERE id = $1`,
            [k.id, series.id, gone.amount_expected, gone.expected_date],
          );
      }
      // A reservation for it already lowered the balance; counting the announcement too would count it twice.
      if (
        i === 0 &&
        (
          await c.query(
            `SELECT 1 FROM transaction t WHERE t.user_id = $1 AND t.account_id = $2 AND t.status = 'pending' AND t.amount = $3 AND t.booking_date BETWEEN $4::date - 7 AND $4::date + 14
           AND (upper(t.counterparty_name) = upper($5) OR (t.merchant_id = $6 AND $6 <> $7)) LIMIT 1`,
            [userId, k.account_id, k.amount, date, k.counterparty_name, k.merchant_id, UNKNOWN_MERCHANT],
          )
        ).rowCount
      )
        continue;
      await c.query(
        `INSERT INTO forecast_item (user_id, account_id, expected_date, amount_expected, amount_min, amount_max, currency, source, recurring_series_id,
                                    category_id, certainty, status, label, commitment_id)
         VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,1,$10,$11,$12)`,
        [
          userId,
          k.account_id,
          date,
          k.amount,
          Math.abs(k.amount),
          k.currency,
          k.kind,
          series?.id ?? null,
          k.to_account_id ? (own ?? k.category_id) : k.category_id,
          diffDays(today, date) > graceDays ? 'missed' : 'expected',
          k.to_name ? `To ${k.to_name}` : k.counterparty_name,
          k.id,
        ],
      );
      // A transfer to one of your own accounts arrives there too: without it free to spend would count
      // money moved between two accounts that both count as money gone.
      if (k.to_account_id) {
        if (incoming)
          await c.query(
            `DELETE FROM forecast_item WHERE id = (
               SELECT id FROM forecast_item WHERE user_id = $1 AND source = 'recurring' AND recurring_series_id = $2 AND abs(expected_date - $3::date) <= $4
               ORDER BY abs(expected_date - $3::date) LIMIT 1)`,
            [userId, incoming.id, date, WINDOW[incoming.cadence] ?? 12],
          );
        await c.query(
          `INSERT INTO forecast_item (user_id, account_id, expected_date, amount_expected, amount_min, amount_max, currency, source, recurring_series_id, category_id, certainty, status, label, commitment_id)
           SELECT $1, a.id, $3, $4, $4, $4, $5, $6, $10, $11, 1, $7, $8, $9 FROM account a WHERE a.id = $2 AND a.status = 'active'`,
          [
            userId,
            k.to_account_id,
            date,
            Math.abs(k.amount),
            k.currency,
            k.kind,
            diffDays(today, date) > graceDays ? 'missed' : 'expected',
            `From ${k.from_name}`,
            k.id,
            incoming?.id ?? null,
            own,
          ],
        );
      }
    }
    if (incoming && k.cadence)
      await c.query(
        `DELETE FROM forecast_item WHERE user_id = $1 AND source = 'recurring' AND recurring_series_id = $2`,
        [userId, incoming.id],
      );
    if (leads) {
      // Whatever the detection still predicts for the pattern is not on the order: the order leads.
      const rest = (
        await c.query(
          `DELETE FROM forecast_item WHERE user_id = $1 AND source = 'recurring' AND recurring_series_id = $2 RETURNING amount_expected, expected_date`,
          [userId, series!.id],
        )
      ).rows;
      if (rest.length)
        await c.query(
          `UPDATE payment_commitment SET replaces_series_id = $2, replaces_amount = coalesce(replaces_amount, $3), replaces_date = coalesce(replaces_date, $4) WHERE id = $1`,
          [k.id, series!.id, rest[0].amount_expected, rest[0].expected_date],
        );
    }
  }
}
export interface Schedule {
  start: Day;
  cadence: Cadence | null;
  end: Day | null;
}
