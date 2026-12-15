import type { Client } from './db.js';
import { Enricher } from './enrich.js';
import { addMonths, monthStart, type Day } from './dates.js';
import { markForDetection } from './recurring.js';
import { categoryByPath } from './reference.js';

export interface IncomingTransaction {
  externalId: string;
  accountRef: string;
  bookingDate: Day;
  amount: number; // minor units, signed; negative = outgoing
  currency?: string;
  description: string;
  counterpartyName?: string | null;
  counterpartyAccount?: string | null;
  status?: 'pending' | 'booked';
}

export interface IngestResult {
  received: number;
  inserted: number;
  duplicates: number;
  unknownAccount: number;
  booked: number; // reservations that became final bookings
}

async function ensurePartitions(c: Client, from: Day, to: Day) {
  for (let m = monthStart(from); m <= to; m = addMonths(m, 1)) {
    const name = `transaction_${m.slice(0, 4)}_${m.slice(5, 7)}`;
    const exists = await c.query('SELECT to_regclass($1) AS t', [name]);
    if (exists.rows[0].t) continue;
    await c.query(`CREATE TABLE ${name} PARTITION OF transaction FOR VALUES FROM ('${m}') TO ('${addMonths(m, 1)}')`);
  }
}

/**
 * Adds (sign = 1) or removes (sign = -1) the given transactions from the rollups.
 * Internal transfers are kept out: they are not spending or income. Of a split payment only the
 * user's own share counts (the amount minus what others pay back).
 */
export async function applyRollup(c: Client, userId: string, ids: string[], sign: 1 | -1) {
  if (!ids.length) return;
  const levels = `(SELECT id FROM category WHERE path = subpath(k.path, 0, 1) AND owner_user_id IS NULL),
              (SELECT id FROM category WHERE nlevel(k.path) >= 2 AND path = subpath(k.path, 0, 2) AND owner_user_id IS NULL),
              (SELECT id FROM category WHERE nlevel(k.path) >= 3 AND path = subpath(k.path, 0, 3) AND owner_user_id IS NULL),
              (SELECT id FROM category WHERE nlevel(k.path) >= 4 AND path = subpath(k.path, 0, 4) AND owner_user_id IS NULL)`;
  for (const [table, col, expr] of [
    ['spend_daily', 'day', 't.booking_date'],
    ['spend_monthly', 'month', `date_trunc('month', t.booking_date)::date`],
  ]) {
    const into = `INSERT INTO ${table} (user_id, ${col}, account_id, category_id, merchant_id, direction, currency,
                             cat_l1, cat_l2, cat_l3, cat_l4, amount_sum, txn_count)`;
    const merge = `ON CONFLICT (user_id, ${col}, account_id, category_id, merchant_id, direction, currency)
       DO UPDATE SET amount_sum = ${table}.amount_sum + EXCLUDED.amount_sum,
                     txn_count = ${table}.txn_count + EXCLUDED.txn_count`;
    // The payment under its own category, without what others pay back (shares) and what was given
    // a category of its own (parts). A payment divided completely is no payment of its own category.
    await c.query(
      `${into}
       SELECT t.user_id, ${expr}, t.account_id, t.category_id, t.merchant_id,
              CASE WHEN t.amount < 0 THEN 'out' ELSE 'in' END, t.currency,
              ${levels},
              $3 * sum(abs(t.amount) - t.shared_out - t.split_out),
              $3 * count(*) FILTER (WHERE t.split_out = 0 OR abs(t.amount) - t.shared_out - t.split_out > 0)
       FROM transaction t JOIN category k ON k.id = t.category_id
       WHERE t.user_id = $1 AND t.id = ANY($2::uuid[]) AND NOT t.is_internal_transfer AND t.status = 'booked'
       GROUP BY 1, 2, 3, 4, 5, 6, 7, k.path
       ${merge}`,
      [userId, ids, sign],
    );
    // Its parts, each under the category it was given.
    await c.query(
      `${into}
       SELECT t.user_id, ${expr}, t.account_id, p.category_id, t.merchant_id, 'out', t.currency,
              ${levels},
              $3 * sum(p.amount), $3 * count(*)
       FROM transaction t JOIN transaction_part p ON p.user_id = t.user_id AND p.transaction_id = t.id
            JOIN category k ON k.id = p.category_id
       WHERE t.user_id = $1 AND t.id = ANY($2::uuid[]) AND NOT t.is_internal_transfer AND t.status = 'booked'
       GROUP BY 1, 2, 3, 4, 5, 6, 7, k.path
       ${merge}`,
      [userId, ids, sign],
    );
  }
}

/** Idempotent ingestion: dedupe → enrich → ledger → rollups, in the caller's database transaction. */
export async function ingest(
  c: Client,
  userId: string,
  items: IncomingTransaction[],
  opts: { source: string; historical?: boolean; createAccounts?: boolean },
): Promise<IngestResult> {
  const res: IngestResult = { received: items.length, inserted: 0, duplicates: 0, unknownAccount: 0, booked: 0 };
  if (!items.length) return res;
  const enricher = await Enricher.load(c);
  const acc = await c.query(`SELECT id, external_ref, currency FROM account WHERE user_id = $1`, [userId]);
  const accounts = new Map<string, { id: string; currency: string }>(acc.rows.map((r) => [r.external_ref, r]));
  const dates = items.map((i) => i.bookingDate).sort();
  await ensurePartitions(c, dates[0], dates[dates.length - 1]);
  const transferCat = categoryByPath('transfers.own_accounts').id;
  const ids: string[] = [];
  const delta = new Map<string, number>();

  for (const it of items) {
    let account = accounts.get(it.accountRef);
    if (!account && opts.createAccounts && /^[\w .:-]{1,64}$/.test(it.accountRef)) {
      // First sight of an account: create it so your own data can be loaded without a set-up step.
      const r = await c.query(
        `INSERT INTO account (user_id, external_ref, type, currency, name, balance) VALUES ($1, $2, 'current', $3, $2, 0)
         ON CONFLICT (user_id, external_ref) DO NOTHING RETURNING id, external_ref, currency`,
        [userId, it.accountRef, it.currency ?? 'EUR'],
      );
      if (r.rowCount) accounts.set(it.accountRef, (account = r.rows[0]));
    }
    if (!account) {
      res.unknownAccount++;
      continue;
    }
    const key = await c.query(
      `INSERT INTO transaction_key (source, external_id, transaction_id, booking_date, user_id)
       VALUES ($1, $2, gen_random_uuid(), $3, $4) ON CONFLICT DO NOTHING RETURNING transaction_id`,
      [opts.source, it.externalId, it.bookingDate, userId],
    );
    if (!key.rowCount) {
      // Known already. A reservation (pending) may become a booking, with the final date and amount;
      // a booking is final and is never changed by a later record.
      const was =
        (it.status ?? 'booked') === 'booked'
          ? (
              await c.query(
                `SELECT t.id, t.amount, t.booking_date FROM transaction_key x JOIN transaction t ON t.id = x.transaction_id AND t.booking_date = x.booking_date
             WHERE x.source = $1 AND x.external_id = $2 AND x.user_id = $3 AND t.status = 'pending'`,
                [opts.source, it.externalId, userId],
              )
            ).rows[0]
          : undefined;
      if (!was) {
        res.duplicates++;
        continue;
      }
      await c.query(
        `UPDATE transaction SET status = 'booked', amount = $3, booking_date = $4, description = $5, counterparty_name = coalesce($6, counterparty_name), updated_at = now()
         WHERE user_id = $1 AND id = $2 AND booking_date = $7`,
        [userId, was.id, it.amount, it.bookingDate, it.description, it.counterpartyName ?? null, was.booking_date],
      );
      await c.query(
        `UPDATE transaction_key SET booking_date = $3 WHERE source = $1 AND external_id = $2 AND user_id = $4`,
        [opts.source, it.externalId, it.bookingDate, userId],
      );
      ids.push(was.id);
      delta.set(account.id, (delta.get(account.id) ?? 0) + it.amount - Number(was.amount));
      res.booked++;
      continue;
    }
    const id = key.rows[0].transaction_id as string;
    const internal =
      !!it.counterpartyAccount && accounts.has(it.counterpartyAccount) && it.counterpartyAccount !== it.accountRef;
    const e = enricher.enrich(it.description, it.counterpartyName, it.amount);
    const categoryId = internal ? transferCat : e.categoryId;
    await c.query(
      `INSERT INTO transaction (id, user_id, account_id, booking_date, status, amount, currency, counterparty_name,
                                counterparty_account, description, merchant_id, category_id, category_source,
                                category_confidence, system_category_id, is_internal_transfer, is_historical)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'system',$13,$12,$14,$15)`,
      [
        id,
        userId,
        account.id,
        it.bookingDate,
        it.status ?? 'booked',
        it.amount,
        it.currency ?? account.currency,
        it.counterpartyName ?? null,
        it.counterpartyAccount ?? null,
        it.description,
        e.merchantId,
        categoryId,
        e.confidence,
        internal,
        !!opts.historical,
      ],
    );
    ids.push(id);
    delta.set(account.id, (delta.get(account.id) ?? 0) + it.amount);
    res.inserted++;
  }
  await applyRollup(c, userId, ids, 1);
  await markForDetection(c, userId, ids);
  for (const [accountId, d] of delta)
    if (d !== 0 || res.inserted)
      await c.query(
        `UPDATE account SET balance = coalesce(balance, 0) + $2, balance_at = now(), last_transaction_at = now(), updated_at = now() WHERE id = $1`,
        [accountId, d],
      );
  await c.query(`UPDATE app_user SET data_version = data_version + 1, updated_at = now() WHERE id = $1`, [userId]);
  return res;
}

/** A user correction always wins; the rollups move with it. */
export async function recategorise(c: Client, userId: string, transactionId: string, categoryId: string) {
  const found = await c.query(`SELECT id FROM transaction WHERE user_id = $1 AND id = $2`, [userId, transactionId]);
  if (!found.rowCount) return false;
  await applyRollup(c, userId, [transactionId], -1);
  await c.query(
    `UPDATE transaction SET category_id = $3, category_source = 'user', category_confidence = 1, updated_at = now()
     WHERE user_id = $1 AND id = $2`,
    [userId, transactionId, categoryId],
  );
  await applyRollup(c, userId, [transactionId], 1);
  await c.query(`DELETE FROM spend_daily WHERE user_id = $1 AND txn_count = 0`, [userId]);
  await c.query(`DELETE FROM spend_monthly WHERE user_id = $1 AND txn_count = 0`, [userId]);
  await c.query(`UPDATE app_user SET data_version = data_version + 1 WHERE id = $1`, [userId]);
  return true;
}

async function dropEmptyRollups(c: Client, userId: string) {
  await c.query(`DELETE FROM spend_daily WHERE user_id = $1 AND txn_count = 0`, [userId]);
  await c.query(`DELETE FROM spend_monthly WHERE user_id = $1 AND txn_count = 0`, [userId]);
  await c.query(`UPDATE app_user SET data_version = data_version + 1 WHERE id = $1`, [userId]);
}

/**
 * A category from the category feed. It is always remembered on the transaction; it replaces the
 * current category unless the user chose that one (a user correction outranks everything).
 */
export async function applyExternalCategory(
  c: Client,
  userId: string,
  transactionId: string,
  categoryId: string,
  confidence: number | null,
): Promise<'applied' | 'kept' | 'missing'> {
  const t = (
    await c.query(`SELECT category_source, is_internal_transfer FROM transaction WHERE user_id = $1 AND id = $2`, [
      userId,
      transactionId,
    ])
  ).rows[0];
  if (!t) return 'missing';
  if (t.category_source === 'user' || t.category_source === 'user_rule' || t.is_internal_transfer) {
    await c.query(
      `UPDATE transaction SET external_category_id = $3, updated_at = now() WHERE user_id = $1 AND id = $2`,
      [userId, transactionId, categoryId],
    );
    return 'kept';
  }
  await applyRollup(c, userId, [transactionId], -1);
  await c.query(
    `UPDATE transaction SET category_id = $3, external_category_id = $3, category_source = 'external', category_confidence = $4, updated_at = now()
     WHERE user_id = $1 AND id = $2`,
    [userId, transactionId, categoryId, confidence],
  );
  await applyRollup(c, userId, [transactionId], 1);
  await dropEmptyRollups(c, userId);
  return 'applied';
}

/**
 * Moves transactions to a merchant that became known after they were booked. The merchant's usual
 * category comes with it, except where the user or the category feed already decided.
 */
export async function assignMerchant(
  c: Client,
  userId: string,
  ids: string[],
  merchantId: string,
  categoryId: string | null,
) {
  if (!ids.length) return;
  await applyRollup(c, userId, ids, -1);
  await c.query(
    `UPDATE transaction SET merchant_id = $3, updated_at = now(),
            system_category_id = coalesce($4, system_category_id),
            category_id = CASE WHEN $4::uuid IS NOT NULL AND category_source IN ('system','none') AND NOT is_internal_transfer THEN $4 ELSE category_id END,
            category_confidence = CASE WHEN $4::uuid IS NOT NULL AND category_source IN ('system','none') THEN 0.95 ELSE category_confidence END
     WHERE user_id = $1 AND id = ANY($2::uuid[])`,
    [userId, ids, merchantId, categoryId],
  );
  await applyRollup(c, userId, ids, 1);
  await dropEmptyRollups(c, userId);
}
